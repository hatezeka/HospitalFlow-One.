import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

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
    backgroundColor: '#F4F7FB',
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
    color: '#12304A',
  },
  subtitle: {
    fontSize: 15,
    color: '#64748B',
    marginTop: 8,
    lineHeight: 22,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#12304A',
    marginBottom: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    padding: 20,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#12304A',
    marginBottom: 6,
  },
  cardDescription: {
    fontSize: 14,
    color: '#64748B',
    lineHeight: 21,
  },
});
