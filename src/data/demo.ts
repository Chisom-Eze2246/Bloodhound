import type { Subscription } from '../lib/types';

/** Sample data for the demo dashboard. Days are relative to today so it always looks fresh. */
type DemoSeed = Omit<Subscription, 'status' | 'currency'>;

const seeds: DemoSeed[] = [
  { id: 'netflix', merchantSlug: 'netflix', name: 'Netflix', plan: 'Standard', category: 'Streaming', amount: 15.49, cycle: 'monthly', avgAmount: 15.49, lastUsedDays: 2, renewsInDays: 12, color: '#b20710' },
  { id: 'spotify', merchantSlug: 'spotify', name: 'Spotify', plan: 'Premium Individual', category: 'Music', amount: 11.99, cycle: 'monthly', avgAmount: 11.99, lastUsedDays: 0, renewsInDays: 20, color: '#1a8f47' },
  { id: 'adobe', merchantSlug: 'adobe', name: 'Adobe Creative Cloud', plan: 'All Apps', category: 'Software', amount: 59.99, cycle: 'monthly', avgAmount: 59.99, lastUsedDays: 122, renewsInDays: 18, color: '#c4210f' },
  { id: 'gym', merchantSlug: 'pulsefit', name: 'PulseFit Gym', plan: 'Monthly membership', category: 'Fitness', amount: 49, cycle: 'monthly', avgAmount: 49, lastUsedDays: 214, renewsInDays: 9, color: '#5b3fd1' },
  { id: 'hbomax', merchantSlug: 'hbomax', name: 'HBO Max', plan: 'With Ads', category: 'Streaming', amount: 16.99, cycle: 'monthly', avgAmount: 16.99, lastUsedDays: 47, renewsInDays: 3, color: '#4b2bb5' },
  { id: 'duolingo', merchantSlug: 'duolingo', name: 'Duolingo', plan: 'Super', category: 'Learning', amount: 12.99, cycle: 'monthly', avgAmount: 12.99, lastUsedDays: 39, renewsInDays: 5, color: '#3f8a00' },
  { id: 'hellofresh', merchantSlug: 'hellofresh', name: 'HelloFresh', plan: '3 meals for 2 people, weekly', category: 'Food', amount: 89.99, cycle: 'monthly', avgAmount: 76.91, lastUsedDays: 6, renewsInDays: 14, color: '#5a8a1f' },
  { id: 'icloud', merchantSlug: 'icloud', name: 'iCloud+', plan: '50 GB', category: 'Storage', amount: 2.99, cycle: 'monthly', avgAmount: 2.99, lastUsedDays: 0, renewsInDays: 22, color: '#1f6fd1' },
  { id: 'chatgpt', merchantSlug: 'chatgpt', name: 'ChatGPT', plan: 'Plus', category: 'Software', amount: 20, cycle: 'monthly', avgAmount: 20, lastUsedDays: 1, renewsInDays: 16, color: '#0d7a63' },
  { id: 'headspace', merchantSlug: 'headspace', name: 'Headspace', plan: 'Annual', category: 'Wellness', amount: 69.99, cycle: 'yearly', avgAmount: 69.99, lastUsedDays: 11, renewsInDays: 140, color: '#d6561f' },
];

export const DEMO_SUBSCRIPTIONS: Subscription[] = seeds.map((s) => ({ ...s, status: 'active', currency: 'USD' }));
