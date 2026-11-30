import datetime as dt

# Brasil não tem horário de verão desde 2019; o fallback fixo -3 evita
# depender do pacote tzdata no Windows.
try:
    from zoneinfo import ZoneInfo
    BR_TZ = ZoneInfo("America/Sao_Paulo")
except Exception:
    BR_TZ = dt.timezone(dt.timedelta(hours=-3))


def now_br() -> dt.datetime:
    """Agora em Brasília, sem tzinfo (formato que o banco guarda)."""
    return dt.datetime.now(BR_TZ).replace(tzinfo=None)


def today_br() -> dt.date:
    return dt.datetime.now(BR_TZ).date()