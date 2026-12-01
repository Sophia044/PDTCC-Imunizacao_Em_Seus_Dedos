// ============================================================
// TELA: Calendário do Profissional
// DESCRIÇÃO: Calendário com (1) agendamentos do profissional e
//            (2) vacinas que ELE aplicou/registrou em cada dia.
//            Ao registrar uma vacinação, ela aparece aqui no dia
//            da aplicação (ponto verde + lista no painel do dia).
// ACESSO: Profissional (Rede Pública e Privada)
// ROTA: /app/(professional)/agenda.tsx
// ============================================================

import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, SlideInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Calendar, DateData } from 'react-native-calendars';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import { Colors } from '../../constants/Colors';
import { AppointmentItem, AppointmentStatus } from '../../constants/MockData';
import { AppointmentCard } from '../../components/professional';
import { listAppointments } from '../../services/api/appointments';
import { listMyVaccinations, type AppliedVaccination } from '../../services/api/vaccinations';
import { useAuth } from '../../contexts/AuthContext';
import { todayIsoBR } from '../../utils/date';

type FilterType = 'all' | AppointmentStatus;

const FILTERS: { key: FilterType; label: string }[] = [
  { key: 'all',       label: 'Todos' },
  { key: 'scheduled', label: 'Agendados' },
  { key: 'done',      label: 'Realizados' },
  { key: 'missed',    label: 'Faltaram' },
];

export default function ProfessionalAgendaScreen() {
  const { professional } = useAuth();
  const network = professional?.networkType ?? 'public';

  const [selectedDate, setSelectedDate] = useState<string>(todayIsoBR());
  const [filter, setFilter]             = useState<FilterType>('all');
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [applied, setApplied]           = useState<AppliedVaccination[]>([]);
  const [loading, setLoading]           = useState(true);

  // Recarrega agendamentos e vacinas aplicadas sempre que a tela ganha foco
  // (ex.: ao voltar da tela "Registrar", a nova dose já aparece aqui)
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      Promise.all([
        listAppointments().catch(() => [] as AppointmentItem[]),
        listMyVaccinations().catch(() => [] as AppliedVaccination[]),
      ])
        .then(([a, v]) => {
          if (!active) return;
          setAppointments(a);
          setApplied(v);
        })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }, [])
  );

  const goToPatientProfile = (patientId: string) => {
    router.push({
      pathname: '/(professional)/patient-profile',
      params: { patientId, network },
    });
  };

  // Um agendamento "realizado" que já virou dose aplicada não deve aparecer duas vezes
  const visibleAppointments = useMemo(() => {
    const appliedKeys = new Set(applied.map(v => `${v.patientId}|${v.vaccine}|${v.date}`));
    return appointments.filter(
      a => !(a.status === 'done' && appliedKeys.has(`${a.patientId}|${a.vaccine}|${a.date}`))
    );
  }, [appointments, applied]);

  // Pontos do calendário: agendamentos + doses aplicadas (verde)
  const markedDates = useMemo(() => {
    const marks: Record<string, any> = {};
    const addDot = (date: string, key: string, color: string) => {
      if (!marks[date]) marks[date] = { dots: [] };
      if (marks[date].dots.length < 3) marks[date].dots.push({ key, color });
    };

    visibleAppointments.forEach(apt => {
      if (!apt.date) return;
      let color = Colors.STATUS.PENDING;
      if (apt.status === 'done') color = Colors.STATUS.COMPLETE;
      if (apt.status === 'missed') color = Colors.STATUS.OVERDUE;
      addDot(apt.date, `apt-${apt.id}`, color);
    });

    applied.forEach(v => addDot(v.date, `vac-${v.id}`, Colors.STATUS.COMPLETE));

    marks[selectedDate] = {
      ...(marks[selectedDate] ?? {}),
      selected: true,
      selectedColor: Colors.PROFESSIONAL,
      selectedTextColor: Colors.NEUTRAL.WHITE,
    };
    return marks;
  }, [selectedDate, visibleAppointments, applied]);

  const filteredAppointments = useMemo(
    () => visibleAppointments
      .filter(apt => apt.date === selectedDate)
      .filter(apt => filter === 'all' || apt.status === filter),
    [selectedDate, visibleAppointments, filter]
  );

  // Vacinas aplicadas no dia: aparecem em "Todos" e "Realizados"
  const dayApplied = useMemo(
    () => (filter === 'all' || filter === 'done')
      ? applied.filter(v => v.date === selectedDate)
      : [],
    [applied, selectedDate, filter]
  );

  const totalOfDay = filteredAppointments.length + dayApplied.length;

  const formattedSelectedDate = useMemo(() => {
    try {
      const [year, month, day] = selectedDate.split('-').map(Number);
      return new Date(year, month - 1, day).toLocaleDateString('pt-BR', {
        weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
      });
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar style="dark" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>

        {/* ── CABEÇALHO ── */}
        <Animated.View entering={FadeIn.duration(400)} style={styles.header}>
          <View style={styles.headerTitleRow}>
            <Ionicons name="calendar-outline" size={26} color={Colors.PROFESSIONAL} style={{ marginRight: 8 }} />
            <View>
              <Text style={styles.title}>Calendário</Text>
              <Text style={styles.subtitle}>Vacinas aplicadas e agendamentos</Text>
            </View>
            {loading && <ActivityIndicator size="small" color={Colors.PROFESSIONAL} style={{ marginLeft: 'auto' }} />}
          </View>
        </Animated.View>

        {/* ── CALENDÁRIO ── */}
        <Animated.View entering={FadeInDown.delay(100).duration(500)} style={styles.calendarWrap}>
          <Calendar
            markingType="multi-dot"
            markedDates={markedDates}
            onDayPress={(day: DateData) => setSelectedDate(day.dateString)}
            current={selectedDate}
            theme={{
              calendarBackground: Colors.NEUTRAL.WHITE,
              selectedDayBackgroundColor: Colors.PROFESSIONAL,
              selectedDayTextColor: Colors.NEUTRAL.WHITE,
              todayTextColor: Colors.PROFESSIONAL,
              todayBackgroundColor: Colors.PROFESSIONAL_LIGHT,
              arrowColor: Colors.PROFESSIONAL,
              monthTextColor: Colors.NEUTRAL.DARK_TEXT,
              textMonthFontWeight: '700',
              textDayFontSize: 14,
              textDayHeaderFontWeight: '600',
            }}
          />
        </Animated.View>

        {/* ── LEGENDA ── */}
        <Animated.View entering={FadeInDown.delay(180).duration(400)} style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: Colors.STATUS.COMPLETE }]} />
            <Text style={styles.legendText}>Aplicada / Realizado</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: Colors.STATUS.PENDING }]} />
            <Text style={styles.legendText}>Agendado</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: Colors.STATUS.OVERDUE }]} />
            <Text style={styles.legendText}>Faltou</Text>
          </View>
        </Animated.View>

        {/* ── PAINEL DO DIA ── */}
        <Animated.View entering={SlideInUp.duration(350)} style={styles.dayPanel}>
          <View style={styles.dayHeader}>
            <Text style={styles.dayTitle}>{formattedSelectedDate}</Text>
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>{totalOfDay} registro(s)</Text>
            </View>
          </View>

          <View style={styles.filterRow}>
            {FILTERS.map(f => {
              const active = filter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setFilter(f.key)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{f.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Vacinas aplicadas pelo profissional neste dia */}
          {dayApplied.length > 0 && (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionLabel}>Vacinas aplicadas por você</Text>
              {dayApplied.map((v, index) => (
                <Animated.View key={v.id} entering={FadeInDown.delay(100 + index * 50).duration(300)}>
                  <TouchableOpacity
                    style={styles.appliedCard}
                    onPress={() => goToPatientProfile(v.patientId)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`Vacina ${v.vaccine} aplicada em ${v.patientName}`}
                  >
                    <View style={styles.appliedIcon}>
                      <Ionicons name="medical" size={18} color={Colors.STATUS.COMPLETE} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.appliedVaccine} numberOfLines={1}>
                        {v.vaccine}{v.dose ? ` · ${v.dose}` : ''}
                      </Text>
                      <Text style={styles.appliedPatient} numberOfLines={1}>{v.patientName}</Text>
                      {(v.lot || v.healthUnit) && (
                        <Text style={styles.appliedMeta} numberOfLines={1}>
                          {[v.lot ? `Lote ${v.lot}` : null, v.healthUnit].filter(Boolean).join(' · ')}
                        </Text>
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={Colors.NEUTRAL.MUTED} />
                  </TouchableOpacity>
                </Animated.View>
              ))}
            </View>
          )}

          {/* Agendamentos do dia */}
          {filteredAppointments.length > 0 && (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionLabel}>Agendamentos</Text>
              {filteredAppointments.map((apt, index) => (
                <Animated.View key={apt.id} entering={FadeInDown.delay(100 + index * 50).duration(300)}>
                  <AppointmentCard appointment={apt} onPress={goToPatientProfile} />
                </Animated.View>
              ))}
            </View>
          )}

          {totalOfDay === 0 && (
            <View style={styles.emptyWrap}>
              <Ionicons name="calendar-outline" size={32} color={Colors.NEUTRAL.MUTED} />
              <Text style={styles.emptyText}>Nenhuma vacina aplicada ou agendamento neste dia.</Text>
            </View>
          )}
        </Animated.View>

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.BACKGROUND },
  scrollContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16 },
  header: { marginBottom: 16 },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '800', color: Colors.NEUTRAL.DARK_TEXT },
  subtitle: { fontSize: 12, color: Colors.NEUTRAL.MUTED, marginTop: 2 },
  calendarWrap: {
    backgroundColor: Colors.NEUTRAL.WHITE,
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
    marginBottom: 12,
  },
  legend: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 16,
    marginBottom: 16,
    backgroundColor: Colors.NEUTRAL.WHITE,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 12, fontWeight: '600', color: Colors.NEUTRAL.MUTED },
  dayPanel: { marginTop: 4 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  dayTitle: { fontSize: 15, fontWeight: '700', color: Colors.NEUTRAL.DARK_TEXT, textTransform: 'capitalize', flex: 1 },
  countBadge: { backgroundColor: Colors.PROFESSIONAL_LIGHT, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  countBadgeText: { fontSize: 12, fontWeight: '700', color: Colors.PROFESSIONAL },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  filterChip: {
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16,
    backgroundColor: Colors.NEUTRAL.WHITE, borderWidth: 1, borderColor: Colors.BORDER,
  },
  filterChipActive: { backgroundColor: Colors.PROFESSIONAL, borderColor: Colors.PROFESSIONAL },
  filterChipText: { fontSize: 12, fontWeight: '600', color: Colors.NEUTRAL.MUTED },
  filterChipTextActive: { color: Colors.NEUTRAL.WHITE },

  sectionBlock: { marginBottom: 8 },
  sectionLabel: {
    fontSize: 12, fontWeight: '700', color: Colors.NEUTRAL.MUTED,
    textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8,
  },

  // Card de vacina aplicada
  appliedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.NEUTRAL.WHITE,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderLeftWidth: 3,
    borderLeftColor: Colors.STATUS.COMPLETE,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  appliedIcon: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: Colors.STATUS.COMPLETE + '18',
    alignItems: 'center', justifyContent: 'center',
  },
  appliedVaccine: { fontSize: 14, fontWeight: '800', color: Colors.NEUTRAL.DARK_TEXT },
  appliedPatient: { fontSize: 12, color: Colors.NEUTRAL.DARK_TEXT, marginTop: 2 },
  appliedMeta: { fontSize: 11, color: Colors.NEUTRAL.MUTED, marginTop: 2 },

  emptyWrap: {
    alignItems: 'center', justifyContent: 'center', padding: 32,
    backgroundColor: Colors.NEUTRAL.WHITE, borderRadius: 16, gap: 8,
  },
  emptyText: { fontSize: 13, color: Colors.NEUTRAL.MUTED, textAlign: 'center' },
});