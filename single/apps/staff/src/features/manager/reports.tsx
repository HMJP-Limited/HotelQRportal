import { duration, human, money, type PropertyAnalytics, type ShiftReport } from './types.js';
import { Empty, Stats } from './ui.js';
export function ShiftReportView({ report, currency }: { report: ShiftReport; currency?: string }) {
  return (
    <>
      <Stats
        items={[
          {
            label: 'Orders',
            value: report.totalOrders,
            detail: `${report.completedOrders} completed`,
          },
          {
            label: 'Net revenue',
            value: money(report.netRevenueMinor, currency),
            detail: 'Gross less reported refunds',
          },
          { label: 'Average order', value: money(report.averageOrderMinor, currency) },
          {
            label: 'Voided / cancelled',
            value: report.voidedOrders,
            detail: `${(report.voidRate * 100).toFixed(1)}% of orders`,
          },
          { label: 'Complimentary', value: report.compedOrders },
          {
            label: 'Delivery p50 / p95',
            value: `${report.deliveryTimeP50Seconds > 0 ? duration(report.deliveryTimeP50Seconds) : '—'} / ${report.deliveryTimeP95Seconds > 0 ? duration(report.deliveryTimeP95Seconds) : '—'}`,
            detail: 'Reported time from placement to delivery',
          },
        ]}
      />
      <div className="manager-report-grid">
        <section className="manager-surface">
          <h3>Revenue breakdown</h3>
          <dl className="manager-facts">
            <dt>Gross completed-order revenue</dt>
            <dd>{money(report.grossRevenueMinor, currency)}</dd>
            <dt>Refunds</dt>
            <dd>{money(report.refundMinor, currency)}</dd>
            <dt>Net revenue</dt>
            <dd>{money(report.netRevenueMinor, currency)}</dd>
          </dl>
        </section>
        <section className="manager-surface">
          <h3>Top items</h3>
          {report.topItems.length ? (
            <ol className="manager-ranking">
              {report.topItems.map((item) => (
                <li key={item.outletMenuItemId}>
                  <span>{item.name}</span>
                  <strong>{item.quantity} sold</strong>
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="No item activity" />
          )}
        </section>
        <section className="manager-surface">
          <h3>Peak hours</h3>
          {report.peakHours.length ? (
            <ol className="manager-ranking">
              {report.peakHours.map((hour) => (
                <li key={hour.hour}>
                  <span>{hour.hour}</span>
                  <strong>{hour.orderCount} orders</strong>
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="No hourly activity" />
          )}
        </section>
      </div>
    </>
  );
}
export function AnalyticsView({ data }: { data: PropertyAnalytics }) {
  const max = Math.max(1, ...data.daily.map((d) => Math.abs(d.revenueMinor)));
  return (
    <>
      <Stats
        items={[
          {
            label: 'Completed sales less refunds · by order date',
            value: money(data.netRevenueMinor, data.currency),
            detail: `Gross ${money(data.grossRevenueMinor, data.currency)} · Refunds ${money(data.refundMinor, data.currency)}`,
          },
          {
            label: 'Orders / completed',
            value: `${data.totalOrders} / ${data.completedOrders}`,
            detail: `${data.cancelledOrders} cancelled`,
          },
          { label: 'Average order', value: money(data.averageOrderMinor, data.currency) },
          {
            label: 'Cart conversion',
            value: data.cartStarts
              ? `${(data.conversionRate * 100).toFixed(1)}%`
              : 'No cart starts',
            detail: `${data.placedCarts} placed · ${data.cartStarts} started`,
          },
          { label: 'Abandoned carts', value: data.abandonedCarts },
          {
            label: 'Guest rating',
            value:
              data.averageRating === null ? 'No ratings' : `${data.averageRating.toFixed(1)} / 5`,
            detail: `${data.ratingCount} ratings`,
          },
          {
            label: 'Recommendation attachment',
            value: data.recommendationOpportunities
              ? `${(data.recommendationAttachmentRate * 100).toFixed(1)}%`
              : 'No opportunities',
            detail: `${data.recommendationAttachments} attached · ${data.recommendationOpportunities} opportunities`,
          },
          { label: 'Reservation handoffs', value: data.reservationHandoffs },
        ]}
      />
      <section className="manager-surface manager-trend" aria-label="Daily completed-order revenue">
        <h3>Daily revenue</h3>
        <p className="manager-muted">
          Completed-order revenue for each reporting day in {data.timeZone}.
        </p>
        {data.daily.length ? (
          <ol>
            {data.daily.map((day) => (
              <li key={day.date}>
                <time>{day.date}</time>
                <div aria-hidden="true">
                  <span
                    className={day.revenueMinor < 0 ? 'is-negative' : ''}
                    style={{ width: `${(Math.abs(day.revenueMinor) / max) * 100}%` }}
                  />
                </div>
                <strong>{money(day.revenueMinor, data.currency)}</strong>
                <small>{day.orders} orders</small>
              </li>
            ))}
          </ol>
        ) : (
          <Empty title="No daily revenue data" />
        )}
      </section>
      <div className="manager-report-grid">
        <section className="manager-surface">
          <h3>Top items by revenue</h3>
          {data.items.length ? (
            <ol className="manager-ranking">
              {data.items.slice(0, 10).map((item) => (
                <li key={item.outletMenuItemId}>
                  <span>
                    {item.name}
                    <small>
                      {item.quantity} sold · {item.orderCount} orders
                    </small>
                  </span>
                  <strong>{money(item.revenueMinor, data.currency)}</strong>
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="No item sales" />
          )}
        </section>
        <section className="manager-surface">
          <h3>Outlet performance</h3>
          {data.outlets.length ? (
            <ol className="manager-ranking">
              {data.outlets.map((outlet) => (
                <li key={outlet.outletId}>
                  <span>
                    {outlet.name}
                    <small>{outlet.orders} orders</small>
                  </span>
                  <strong>{money(outlet.revenueMinor, data.currency)}</strong>
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="No outlet activity" />
          )}
        </section>
        <section className="manager-surface">
          <h3>Demand &amp; payment mix</h3>
          <ol className="manager-ranking">
            {data.peakHours.slice(0, 8).map((hour) => (
              <li key={hour.hour}>
                <span>{hour.hour}</span>
                <strong>{hour.orderCount} orders</strong>
              </li>
            ))}
            {data.paymentMethods.map((method) => (
              <li key={method.method}>
                <span>{human(method.method)}</span>
                <strong>{method.orderCount} orders</strong>
              </li>
            ))}
          </ol>
          {!data.peakHours.length && !data.paymentMethods.length && (
            <Empty title="No demand or payment activity" />
          )}
        </section>
        <section className="manager-surface">
          <h3>Reservation sources</h3>
          {data.reservationHandoffSources?.length ? (
            <ol className="manager-ranking">
              {data.reservationHandoffSources.map((source) => (
                <li key={source.source}>
                  <span>{source.source === 'guest_qr' ? 'Guest QR' : 'Native app'}</span>
                  <strong>{source.count}</strong>
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="No reservation handoffs" />
          )}
        </section>
      </div>
    </>
  );
}
