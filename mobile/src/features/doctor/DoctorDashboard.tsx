import React from 'react';
import {
  DashboardScreen,
  type DashboardFeature,
} from '../shared/DashboardScreen';

const doctorFeatures: DashboardFeature[] = [
  {
    id: 'appointments',
    title: 'Terminet e mia',
    description: 'Shiko dhe menaxho terminet e pacienteve.',
  },
  {
    id: 'patients',
    title: 'Pacientet e mi',
    description: 'Shiko pacientet per te cilet je i autorizuar.',
  },
  {
    id: 'lab-results',
    title: 'Analizat dhe rezultatet',
    description: 'Shiko kerkesat dhe rezultatet e analizave.',
  },
  {
    id: 'tasks',
    title: 'Detyrat dhe kerkesat',
    description: 'Menaxho detyrat dhe kerkesat ditore.',
  },
  {
    id: 'notifications',
    title: 'Njoftimet',
    description: 'Shiko njoftimet dhe mesazhet e reja.',
  },
];

export function DoctorDashboard() {
  return (
    <DashboardScreen
      title="Paneli i Mjekut"
      subtitle="Mire se vini ne HospitalFlow One."
      features={doctorFeatures}
    />
  );
}
