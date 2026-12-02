# ============================================================
# ROUTER: Registro de vacinação
# Endpoint principal usado pela tela "Registrar Vacinação"
# (app/(professional)/register-vaccine.tsx).
# ============================================================

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app import models, schemas, utils
from app.database import get_db
from app.deps import current_professional

from app.timeutils import today_br

router = APIRouter(prefix="/vaccinations", tags=["Vacinações"])


def _get_or_create_vaccine(db: Session, name: str) -> models.Vaccine:
    vaccine = db.query(models.Vaccine).filter_by(name=name).first()
    if vaccine:
        return vaccine
    vaccine = models.Vaccine(name=name)
    db.add(vaccine)
    db.flush()
    return vaccine


def _professional_active_unit(db: Session, professional: models.Professional) -> models.HealthUnit:
    link = next((l for l in professional.unit_links if l.active), None)
    if link is None:
        raise HTTPException(400, "Profissional não está vinculado a nenhuma unidade de saúde.")
    return link.health_unit


def _resolve_health_unit(
    db: Session, professional: models.Professional, health_unit_id: str | None
) -> models.HealthUnit:
    """
    Determina a unidade de saúde do registro de vacinação.

    - Se `health_unit_id` não for informado, usa a unidade vinculada
      ao profissional autenticado (comportamento padrão/travado da
      tela de registro).
    - Se for informado, precisa ser o ID de uma unidade ativa
      realmente cadastrada em `health_units` — nunca um texto livre.
      O front-end só permite essa troca depois de o profissional
      confirmar o próprio CRM/COREN em POST /professionals/me/verify-registry
      e selecionar a unidade em uma lista (não digitar livremente),
      mas o backend valida de qualquer forma, já que é a fonte da
      verdade.
    """
    if not health_unit_id:
        return _professional_active_unit(db, professional)

    try:
        unit_id = int(health_unit_id)
    except (TypeError, ValueError):
        raise HTTPException(400, "Unidade de saúde inválida.")

    unit = db.get(models.HealthUnit, unit_id)
    if unit is None or not unit.active:
        raise HTTPException(400, "Unidade de saúde inválida.")
    return unit


@router.post("", response_model=schemas.VaccineOut, status_code=201)
def register_vaccination(
    payload: schemas.VaccinationCreateRequest,
    db: Session = Depends(get_db),
    professional: models.Professional = Depends(current_professional),
):
    patient = db.get(models.Patient, int(payload.patient_id))
    if patient is None:
        raise HTTPException(404, "Paciente não encontrado.")

    vaccine = _get_or_create_vaccine(db, payload.vaccine)
    health_unit = _resolve_health_unit(db, professional, payload.health_unit_id)

    try:
        application_date = utils.parse_br_date(payload.date)
    except ValueError:
        raise HTTPException(400, "Data de aplicação inválida. Use DD/MM/AAAA.")

    today = today_br()
    try:
        one_year_ago = today.replace(year=today.year - 1)
    except ValueError:  # hoje é 29/02
        one_year_ago = today.replace(year=today.year - 1, day=28)

    if application_date > today:
        raise HTTPException(400, "Não é possível registrar vacinação com data futura.")
    if application_date < one_year_ago:
        raise HTTPException(400, "Só é possível registrar vacinações realizadas no último ano.")

    record = models.VaccinationRecord(
        patient_id=patient.id,
        vaccine_id=vaccine.id,
        professional_id=professional.id,
        health_unit_id=health_unit.id,
        dose=payload.dose,
        manufacturer=payload.manufacturer,
        lot=payload.lot,
        application_date=utils.parse_br_date(payload.date),
        notes=payload.notes,
        network_type=payload.network_type,
    )
    db.add(record)

    # ----------------------------------------------------------------
    # Ao registrar a vacina, marcar como "done" todos os agendamentos
    # pendentes (scheduled) do mesmo paciente para essa mesma vacina.
    # Isso garante que vacinas atrasadas (overdue) saiam do histórico
    # assim que forem efetivamente aplicadas.
    # ----------------------------------------------------------------
    pending_appointments = (
        db.query(models.Appointment)
        .filter(
            models.Appointment.patient_id == patient.id,
            models.Appointment.vaccine_id == vaccine.id,
            models.Appointment.status == "scheduled",
        )
        .all()
    )
    for appt in pending_appointments:
        appt.status = "done"

    # ----------------------------------------------------------------
    # Campanhas: se existe campanha ativa (e dentro do prazo) NESTA
    # unidade para esta vacina, soma +1 na meta aplicada.
    # O UPDATE é feito no banco (applied = applied + 1) para não perder
    # contagem se dois profissionais registrarem ao mesmo tempo.
    # Fica na mesma transação do registro da dose: se algo falhar,
    # nenhum dos dois é gravado.
    # ----------------------------------------------------------------
    db.query(models.Campaign).filter(
        models.Campaign.health_unit_id == health_unit.id,
        models.Campaign.vaccine_id == vaccine.id,
        models.Campaign.active.is_(True),
        models.Campaign.deadline >= today_br(),
    ).update(
        {models.Campaign.applied: models.Campaign.applied + 1},
        synchronize_session=False,
    )

    db.commit()
    db.refresh(record)

    return schemas.VaccineOut(
        id=f"vac-{record.id}",
        name=vaccine.name,
        date=utils.to_iso_date(record.application_date),
        status="complete",
        dose=record.dose,
        location=health_unit.name,
        notes=record.notes,
    )


@router.get("", response_model=list[schemas.VaccineOut])
def list_vaccinations(
    patient_id: int,
    db: Session = Depends(get_db),
    _professional: models.Professional = Depends(current_professional),
):
    patient = db.get(models.Patient, patient_id)
    if patient is None:
        raise HTTPException(404, "Paciente não encontrado.")
    return utils.build_patient_vaccine_history(patient)

@router.get("/mine", response_model=list[schemas.AppliedVaccinationOut])
def list_my_applied_vaccinations(
    date: str | None = Query(default=None, description="YYYY-MM-DD"),
    db: Session = Depends(get_db),
    professional: models.Professional = Depends(current_professional),
):
    """Doses aplicadas pelo profissional autenticado (alimenta o calendário dele)."""
    q = db.query(models.VaccinationRecord).filter(
        models.VaccinationRecord.professional_id == professional.id,
        models.VaccinationRecord.status != "cancelled",
    )
    if date:
        q = q.filter(models.VaccinationRecord.application_date == dt.date.fromisoformat(date))
    records = q.order_by(models.VaccinationRecord.application_date.desc(), models.VaccinationRecord.id.desc()).all()

    return [
        schemas.AppliedVaccinationOut(
            id=str(r.id),
            date=utils.to_iso_date(r.application_date),
            patient_id=str(r.patient_id),
            patient_name=r.patient.user.name,
            vaccine=r.vaccine.name,
            dose=r.dose,
            manufacturer=r.manufacturer,
            lot=r.lot,
            health_unit=r.health_unit.name if r.health_unit else None,
        )
        for r in records
    ]