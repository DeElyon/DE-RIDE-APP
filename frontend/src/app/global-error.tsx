'use client';

import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

/** Last-resort boundary: renders without depending on the root layout/providers. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('DE RIDE fatal error', { message: error.message, digest: error.digest });
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#1B2428', color: '#eef6f7', fontFamily: 'system-ui, sans-serif' }}>
        <main style={{ minHeight: '100svh', display: 'grid', placeItems: 'center', padding: 20 }}>
          <section style={{ maxWidth: 460, padding: 28, border: '1px solid #324149', borderRadius: 18, background: '#243036', textAlign: 'center' }}>
            <span style={{ display: 'grid', placeItems: 'center', width: 56, height: 56, margin: '0 auto 18px', borderRadius: 16, background: '#4a242833', color: '#ff9f96' }}><AlertTriangle size={26} /></span>
            <h1 style={{ margin: '0 0 10px', fontSize: 22 }}>DE RIDE needs a restart</h1>
            <p style={{ margin: '0 0 22px', color: '#a8b8bd', fontSize: 13, lineHeight: 1.7 }}>Something unexpected stopped the app. Your account details are safe. Restarting usually clears it.</p>
            <button type="button" onClick={reset} style={{ minHeight: 48, padding: '0 20px', border: 0, borderRadius: 10, background: '#1A7D82', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>
              <RefreshCw size={16} style={{ verticalAlign: 'middle', marginRight: 8 }} /> Restart DE RIDE
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
