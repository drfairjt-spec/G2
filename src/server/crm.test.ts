import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  computeCustomerMetrics,
  daysUntilBirthday,
  formatShamsi,
  loyaltyTier,
  parseShamsi,
  renderTemplate,
  scoreFrequency,
  scoreRecency,
  CrmRequest,
} from './crm';

const TODAY = new Date(Date.UTC(2026, 10, 13)); // 1405/08/22
const daysAgo = (n: number) => formatShamsi(new Date(TODAY.getTime() - n * 86_400_000));
const req = (daysBack: number, status: CrmRequest['status'] = 'accepted', price = 1_000_000, targetId = 'a1'): CrmRequest => ({
  id: `r${daysBack}${status}`,
  clientId: 'c1',
  targetId,
  serviceType: 'کراتین',
  preferredDate: daysAgo(daysBack),
  status,
  price,
});

test('parseShamsi handles Persian digits and unpadded dates', () => {
  assert.equal(formatShamsi(parseShamsi('۱۴۰۵/۸/۲۲')!), '1405/08/22');
  assert.equal(formatShamsi(parseShamsi('1405/08/22')!), '1405/08/22');
  assert.equal(parseShamsi('garbage'), null);
  assert.equal(parseShamsi('1405/13/01'), null);
  assert.equal(formatShamsi(TODAY), '1405/08/22');
});

test('recency and frequency thresholds', () => {
  assert.equal(scoreRecency(10), 5);
  assert.equal(scoreRecency(45), 4);
  assert.equal(scoreRecency(200), 1);
  assert.equal(scoreRecency(undefined), 0);
  assert.equal(scoreFrequency(0), 0);
  assert.equal(scoreFrequency(2), 2);
  assert.equal(scoreFrequency(9), 5);
});

test('classify maps RFM to lifecycle segments', () => {
  assert.equal(classify(0, 0, 0), 'prospect');
  assert.equal(classify(5, 5, 9), 'champions');
  assert.equal(classify(3, 3, 3), 'loyal');
  assert.equal(classify(2, 3, 3), 'at_risk');
  assert.equal(classify(5, 1, 1), 'new');
  assert.equal(classify(3, 2, 2), 'promising');
  assert.equal(classify(2, 1, 1), 'hibernating');
  assert.equal(classify(1, 1, 1), 'lost');
});

test('metrics: visits, spend, cycle and overdue rebooking', () => {
  const m = computeCustomerMetrics('c1', [req(130), req(170), req(210), req(5, 'cancelled'), req(1, 'pending')], r => r.price ?? 0, TODAY);
  assert.equal(m.totalVisits, 3);
  assert.equal(m.lifetimeSpend, 3_000_000);
  assert.equal(m.daysSinceLastVisit, 130);
  assert.equal(m.avgVisitIntervalDays, 40);
  assert.equal(m.rebookingOverdue, true);
  assert.equal(m.segment, 'at_risk');
  assert.equal(m.openRequests, 1);
  assert.equal(m.cancellations, 1);
  assert.equal(m.pointsEarned, 30);
});

test('future accepted bookings are not visits and suppress the overdue flag', () => {
  const future = { ...req(0), preferredDate: formatShamsi(new Date(TODAY.getTime() + 3 * 86_400_000)) };
  const m = computeCustomerMetrics('c1', [req(130), req(170), future], r => r.price ?? 0, TODAY);
  assert.equal(m.totalVisits, 2);
  assert.equal(m.upcomingBookings, 1);
  assert.equal(m.rebookingOverdue, false);
});

test('price falls back to the resolver when a request has none', () => {
  const m = computeCustomerMetrics('c1', [{ ...req(3), price: undefined }], () => 2_500_000, TODAY);
  assert.equal(m.lifetimeSpend, 2_500_000);
  assert.equal(m.segment, 'new');
});

test('loyalty tiers and birthdays', () => {
  assert.equal(loyaltyTier(0), 'برنزی');
  assert.equal(loyaltyTier(150), 'طلایی');
  assert.equal(loyaltyTier(1000), 'الماس');
  assert.equal(daysUntilBirthday('1370/08/22', TODAY), 0);
  assert.equal(daysUntilBirthday('08/25', TODAY), 3);
  assert.ok((daysUntilBirthday('08/21', TODAY) ?? 0) > 360); // already passed this year
  assert.equal(daysUntilBirthday('bad', TODAY), null);
});

test('renderTemplate fills known placeholders only', () => {
  assert.equal(renderTemplate('{name} - {salon} - {x}', { name: 'الناز', salon: 'لجند' }), 'الناز - لجند - {x}');
});
