import { useT } from '../i18n';

/** Last-resort screen when the whole UI tree fails (P14.14): the error is already recorded; offer a reload. */
export function AppCrash() {
  const t = useT();
  return (
    <div className="app-fallback" data-testid="app-error">
      <h1>Block Betrayal</h1>
      <p>{t.appError}</p>
      <button className="btn btn-orange" onClick={() => location.reload()}>
        {t.appReload}
      </button>
    </div>
  );
}
