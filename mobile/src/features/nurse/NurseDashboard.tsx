import React from 'react';
import {
  DashboardScreen,
  type DashboardFeature,
} from '../shared/DashboardScreen';

const nurseFeatures: DashboardFeature[] = [
  {
    id: 'assigned-patients',
    title: 'Pacientet e caktuar',
    description: 'Shiko pacientet qe ke ne kujdes.',
  },
  {
    id: 'daily-tasks',
    title: 'Detyrat ditore',
    description: 'Organizo dhe percjell detyrat e turnit.',
  },
  {
    id: 'doctor-requests',
    title: 'Kerkesat e mjekut',
    description: 'Shiko kerkesat dhe udhezimet e mjekeve.',
  },
  {
    id: 'rooms',
    title: 'Dhomat',
    description: 'Percjell statusin dhe nevojat e dhomave.',
  },
  {
    id: 'urgent-notifications',
    title: 'Njoftimet urgjente',
    description: 'Shiko njoftimet qe kerkojne vemendje.',
  },
];

export function NurseDashboard() {
  return (
    <DashboardScreen
      title="Paneli i Infermierit"
      subtitle="Menaxho aktivitetet e turnit ne HospitalFlow One."
      features={nurseFeatures}
    />
  );
}
