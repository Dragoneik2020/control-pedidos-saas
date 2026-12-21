'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

interface CreateTenantResponse {
  slug?: string;
  message?: string;
}

export default function OnboardingForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const suggestedSlug = slugify(name);
  const effectiveSlug = slugTouched ? slug : suggestedSlug;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          slug: effectiveSlug,
          timezone: 'America/Santiago',
          countryCode: 'CL',
        }),
      });
      const data = (await res.json()) as CreateTenantResponse;
      if (!res.ok || !data.slug) {
        setError(typeof data.message === 'string' ? data.message : 'No se pudo crear el negocio.');
        return;
      }
      router.push(`/${data.slug}`);
      router.refresh();
    } catch {
      setError('No se pudo conectar con el servidor. Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="business-name">Nombre del negocio</label>
        <input
          id="business-name"
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Panadería La Rosa"
          minLength={2}
          maxLength={120}
          required
          autoFocus
        />
      </div>
      <div className="field">
        <label htmlFor="business-slug">Enlace del panel</label>
        <input
          id="business-slug"
          name="slug"
          value={effectiveSlug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(slugify(e.target.value));
          }}
          placeholder="panaderia-la-rosa"
          minLength={3}
          maxLength={40}
          pattern="[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])?"
          required
        />
        <span className="field-hint">
          Tu panel quedará en /{effectiveSlug || 'tu-negocio'} · minúsculas, números y guiones.
        </span>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="form-row">
        <button className="button button-primary" type="submit" disabled={saving}>
          {saving ? 'Creando…' : 'Crear negocio'}
        </button>
      </div>
    </form>
  );
}
