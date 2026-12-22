import { formatClp, formatDay } from '../../lib/api';
import type { OrderItem } from '../../lib/panel-types';
import OrderActions from './order-actions';

const PRIORITY_CLASS: Record<string, string> = {
  Alta: 'pill pill-alta',
  Media: 'pill',
  Baja: 'pill',
};

export default function OrderCard({ order, tenantId }: { order: OrderItem; tenantId: string }) {
  return (
    <article className="order-card">
      <header className="order-head">
        <span className="order-id">{order.id}</span>
        <span className="order-badges">
          {order.paid ? <span className="pill pill-ok">Pagado</span> : null}
          <span className={PRIORITY_CLASS[order.priority] ?? 'pill'}>{order.priority}</span>
        </span>
      </header>
      <h3>{order.client}</h3>
      <p className="order-product">
        {order.product} × {order.quantity}
      </p>
      <footer className="order-foot">
        <span>Entrega: {formatDay(order.deliveryDate)}</span>
        <span className="order-status">{order.status}</span>
        <strong>{formatClp(order.amount * order.quantity)}</strong>
      </footer>
      <OrderActions tenantId={tenantId} orderId={order.id} status={order.status} paid={order.paid} />
    </article>
  );
}
