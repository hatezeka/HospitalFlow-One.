import React from 'react';
import {
  DashboardScreen,
  type DashboardFeature,
} from '../shared/DashboardScreen';

const cleanerFeatures: DashboardFeature[] = [
  {
    id: 'daily-tasks',
    title: 'Detyrat e mia',
    description: 'Shiko detyrat e pastrimit per sot.',
  },
  {
    id: 'cleaning-requests',
    title: 'Kerkesat per pastrim',
    description: 'Shiko kerkesat e reja per pastrim.',
  },
  {
    id: 'rooms',
    title: 'Dhomat dhe hapesirat',
    description: 'Percjell statusin e pastrimit te dhomave.',
  },
  {
    id: 'report-issue',
    title: 'Raporto problem',
    description: 'Raporto probleme me pajisjet ose hapesirat.',
  },
  {
    id: 'notifications',
    title: 'Njoftimet',
    description: 'Shiko njoftimet dhe ndryshimet e detyrave.',
  },
];

export function CleanerDashboard() {
  return (
    <DashboardScreen
      title="Paneli i Pastruesit"
      subtitle="Menaxho detyrat e pastrimit ne HospitalFlow One."
      features={cleanerFeatures}
    />
  );
}
