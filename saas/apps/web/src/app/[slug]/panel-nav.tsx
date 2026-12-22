'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function PanelNav({ slug }: { slug: string }) {
  const pathname = usePathname();
  const items = [
    { href: `/${slug}`, label: 'Activos' },
    { href: `/${slug}/historial`, label: 'Historial' },
    { href: `/${slug}/agenda`, label: 'Agenda' },
    { href: `/${slug}/configuracion`, label: 'Configuración' },
    { href: `/${slug}/facturacion`, label: 'Plan' },
  ];

  return (
    <nav className="panel-nav" aria-label="Secciones del panel">
      {items.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={active ? 'panel-nav-link panel-nav-link-active' : 'panel-nav-link'}
            aria-current={active ? 'page' : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
