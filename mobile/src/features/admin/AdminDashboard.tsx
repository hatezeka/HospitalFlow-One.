import React from 'react';
import {
  DashboardScreen,
  type DashboardFeature,
} from '../shared/DashboardScreen';

const adminFeatures: DashboardFeature[] = [
  {
    id: 'users',
    title: 'Menaxhimi i perdoruesve',
    description: 'Shiko dhe menaxho llogarite e perdoruesve.',
  },
  {
    id: 'roles',
    title: 'Rolet dhe autorizimet',
    description: 'Menaxho rolet dhe lejet e aksesit.',
  },
  {
    id: 'requests',
    title: 'Kerkesat',
    description: 'Percjell kerkesat dhe statusin e tyre.',
  },
  {
    id: 'activity',
    title: 'Aktivitetet e sistemit',
    description: 'Shiko aktivitetet dhe regjistrimet e auditimit.',
  },
  {
    id: 'settings',
    title: 'Konfigurimet',
    description: 'Menaxho konfigurimet e HospitalFlow One.',
  },
];

export function AdminDashboard() {
  return (
    <DashboardScreen
      title="Paneli i Administratorit"
      subtitle="Menaxho HospitalFlow One."
      features={adminFeatures}
    />
  );
}
