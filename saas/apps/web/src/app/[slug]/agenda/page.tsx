import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet, formatClp, formatDay } from '../../../lib/api';
import type { AgendaDay, TenantPanelData } from '../../../lib/panel-types';

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const DOW = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function monthKey(year: number, month: number): string {
  return `${year}-${pad(month + 1)}`;
}

function shiftMonth(key: string, delta: number): string {
  const [year, month] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return monthKey(date.getUTCFullYear(), date.getUTCMonth());
}

export default async function AgendaPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mes?: string; dia?: string }>;
}) {
  const { slug } = await params;
  const { mes, dia } = await searchParams;

  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const tenant = tenantRes.data.tenant;

  const now = new Date();
  const currentKey = monthKey(now.getUTCFullYear(), now.getUTCMonth());
  const key = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : currentKey;
  const [year, month] = key.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const from = `${key}-01`;
  const to = `${key}-${pad(daysInMonth)}`;

  const agenda = await apiGet<AgendaDay[]>(`/api/v1/tenants/${tenant.id}/agenda?from=${from}&to=${to}`);
  const byDate = new Map((agenda.data ?? []).map((day) => [day.date, day.orders]));

  // Lunes = 0 … domingo = 6
  const firstDow = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells: Array<string | null> = [
    ...Array<string | null>(firstDow).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${key}-${pad(i + 1)}`),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const selected = dia && byDate.has(dia) ? dia : null;
  const selectedOrders = selected ? (byDate.get(selected) ?? []) : [];
  const today = `${currentKey}-${pad(now.getUTCDate())}`;

  return (
    <>
      <p className="eyebrow">Agenda</p>
      <h1 className="panel-title">Entregas por día.</h1>

      {!agenda.ok ? (
        <section className="panel-card panel-wide">
          <h2>Agenda no disponible</h2>
          <p>Conecta Google Drive y crea la hoja de pedidos para ver tus entregas.</p>
        </section>
      ) : (
        <>
          <div className="calendar-head">
            <Link className="calendar-nav" href={`/${slug}/agenda?mes=${shiftMonth(key, -1)}`} aria-label="Mes anterior">
              ←
            </Link>
            <h2 className="calendar-title">
              {MONTHS[month - 1]} {year}
            </h2>
            <Link className="calendar-nav" href={`/${slug}/agenda?mes=${shiftMonth(key, 1)}`} aria-label="Mes siguiente">
              →
            </Link>
            <Link className="calendar-today" href={`/${slug}/agenda`}>
              Hoy
            </Link>
          </div>

          <div className="calendar" role="grid" aria-label={`Calendario de ${MONTHS[month - 1]} ${year}`}>
            {DOW.map((d) => (
              <span key={d} className="calendar-dow">
                {d}
              </span>
            ))}
            {cells.map((date, index) => {
              if (!date) return <span key={`empty-${index}`} className="calendar-cell calendar-cell-empty" />;
              const orders = byDate.get(date) ?? [];
              const hasAlta = orders.some((o) => o.priority === 'Alta');
              const classes = [
                'calendar-cell',
                date === today ? 'calendar-cell-today' : '',
                date === selected ? 'calendar-cell-selected' : '',
                orders.length > 0 ? 'calendar-cell-active' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <Link
                  key={date}
                  href={`/${slug}/agenda?mes=${key}&dia=${date}`}
                  className={classes}
                  aria-label={`${formatDay(date)}: ${orders.length} pedido(s)`}
                >
                  <span className="calendar-day">{Number(date.slice(8))}</span>
                  {orders.length > 0 ? (
                    <span className="calendar-meta">
                      <span className={hasAlta ? 'calendar-count calendar-count-alta' : 'calendar-count'}>
                        {orders.length}
                      </span>
                      <span className="calendar-dots" aria-hidden="true">
                        {orders.slice(0, 3).map((o) => (
                          <i key={o.id} className={o.priority === 'Alta' ? 'dot dot-alta' : 'dot'} />
                        ))}
                      </span>
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>

          <section className="panel-card panel-wide">
            <header className="agenda-head">
              <h2>{selected ? formatDay(selected) : 'Selecciona un día'}</h2>
              {selected ? (
                <span className="pill">
                  {selectedOrders.length} pedido{selectedOrders.length === 1 ? '' : 's'} ·{' '}
                  {formatClp(selectedOrders.reduce((sum, o) => sum + o.amount * o.quantity, 0))}
                </span>
              ) : null}
            </header>
            {selected ? (
              selectedOrders.length > 0 ? (
                <ul className="agenda-items">
                  {selectedOrders.map((order) => (
                    <li key={order.id}>
                      <span className="order-id">{order.id}</span>
                      <span>{order.client}</span>
                      <span>{order.product}</span>
                      <span className="order-status">{order.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Sin pedidos ese día.</p>
              )
            ) : (
              <p>Toca un día del calendario para ver sus entregas.</p>
            )}
          </section>
        </>
      )}
    </>
  );
}
