// The sheet of the brief (Phase 10b): the model of shared/sheet.ts drawn with React, the same one «Exportar PDF»
// prints. The brand comes in CSS variables; the logo, always as an <img> (an SVG never becomes part of the page).
import { useEffect, useState, type CSSProperties } from 'react';
import type { ProfileView } from '../../shared/ipc';
import { NOTHING_SAID } from '../../shared/brief';
import { SHEET_FOOT_RIGHT, type SheetModel } from '../../shared/sheet';
import { api, Blanks } from './ui';

export function Sheet({ model, logo }: { model: SheetModel; logo: string | null }) {
  const { look } = model;
  const style = {
    '--b-font': look.font,
    ...(look.title ? { '--b-title': look.title } : {}),
    ...(look.rule ? { '--b-rule': look.rule } : {}),
    ...(look.mark ? { '--b-mark': look.mark } : {}),
  } as CSSProperties;
  const showLogo = !!model.head && !!logo;
  return (
    <article className={'paper' + (look.branded ? ' branded' : '') + (look.rule ? ' ruled' : '')} style={style}>
      {model.head && (showLogo || model.head.title || model.head.line) && (
        <div className="p-head">
          {showLogo && <img className="p-logo" src={logo!} alt="" draggable={false} />}
          <span className="who-b">
            {model.head.title && <b>{model.head.title}</b>}
            {model.head.line}
          </span>
        </div>
      )}
      <h2>{model.title}</h2>
      <p className="pmeta">{model.meta}</p>
      {model.goal && (
        <p className="p-goal">
          <b>Objetivo:</b> {model.goal}
        </p>
      )}
      {model.sections.map((s) => (
        <section key={s.name}>
          <h4>{s.name}</h4>
          {!s.items.length ? (
            <p className="none">{NOTHING_SAID}</p>
          ) : s.prose ? (
            <p>
              <Blanks text={s.items[0]} />
            </p>
          ) : (
            <ul>
              {s.items.map((p) => (
                <li key={p}>
                  <Blanks text={p} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {model.foot !== null && (
        <div className="p-foot">
          <span>{model.foot}</span>
          <span>{SHEET_FOOT_RIGHT}</span>
        </div>
      )}
    </article>
  );
}

/** The profile and its brand, read again when `tick` goes up; the logo only when it changed. */
export function useBrand(tick: number): { view: ProfileView | null; logo: string | null; reload: () => void } {
  const [view, setView] = useState<ProfileView | null>(null);
  const [logo, setLogo] = useState<{ id: string; url: string | null } | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let stale = false;
    void api.profile.get().then((v) => !stale && setView(v));
    return () => void (stale = true);
  }, [tick, n]);
  const id = view?.brand.logo?.id ?? null;
  useEffect(() => {
    if (!id) return setLogo(null);
    if (logo?.id === id) return;
    let stale = false;
    void api.profile.logo().then((url) => !stale && setLogo({ id, url }));
    return () => void (stale = true);
  }, [id]);
  return { view, logo: id && logo?.id === id ? logo.url : null, reload: () => setN((x) => x + 1) };
}
