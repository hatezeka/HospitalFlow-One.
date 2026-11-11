import React from 'react';
import {
  DashboardScreen,
  type DashboardFeature,
} from '../shared/DashboardScreen';

const patientFeatures: DashboardFeature[] = [
  {
    id: 'appointments',
    title: 'Terminet e mia',
    description: 'Rezervo dhe shiko terminet me mjekun.',
  },
  {
    id: 'lab-results',
    title: 'Rezultatet e analizave',
    description: 'Shiko rezultatet e analizave te tua.',
  },
  {
    id: 'visit-history',
    title: 'Historiku i vizitave',
    description: 'Shiko vizitat dhe konsultimet e kaluara.',
  },
  {
    id: 'documents',
    title: 'Dokumentet e mia',
    description: 'Shiko dokumentet dhe raportet mjekesore.',
  },
  {
    id: 'notifications',
    title: 'Njoftimet',
    description: 'Shiko njoftimet dhe rikujtimet.',
  },
];

export function PatientDashboard() {
  return (
    <DashboardScreen
      title="Paneli i Pacientit"
      subtitle="Mire se vini ne HospitalFlow One."
      features={patientFeatures}
    />
  );
}
