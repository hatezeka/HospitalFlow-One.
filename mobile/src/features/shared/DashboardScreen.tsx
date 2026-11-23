import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { HF, Radius } from '@/constants/theme';

export interface DashboardFeature {
  id: string;
  title: string;
  description: string;
}

interface DashboardScreenProps {
  title: string;
  subtitle: string;
  features: DashboardFeature[];
}

export function DashboardScreen({
  title,
  subtitle,
  features,
}: DashboardScreenProps) {
  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>

      <Text style={styles.sectionTitle}>
        Shërbimet
      </Text>

      {features.map((feature) => (
        <View key={feature.id} style={styles.card}>
          <Text style={styles.cardTitle}>
            {feature.title}
          </Text>

          <Text style={styles.cardDescription}>
            {feature.description}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: HF.background,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  header: {
    marginBottom: 28,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: HF.text,
  },
  subtitle: {
    fontSize: 15,
    color: HF.textMuted,
    marginTop: 8,
    lineHeight: 22,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: HF.text,
    marginBottom: 16,
  },
  card: {
    backgroundColor: HF.surface,
    padding: 20,
    borderRadius: Radius.lg,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: HF.border,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: HF.text,
    marginBottom: 6,
  },
  cardDescription: {
    fontSize: 14,
    color: HF.textMuted,
    lineHeight: 21,
  },
});
