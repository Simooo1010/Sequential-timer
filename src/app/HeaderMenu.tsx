import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from './Icon';
import { FeedbackDialog } from '../features/feedback/FeedbackDialog';

/** Header menu with Settings and Account. Escape, a click outside or focus moving outside closes it. */
export function HeaderMenu() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // True between a pointer press inside the menu area and the end of that click.
  // Safari does not focus links on click, so the blur that the press causes has
  // no relatedTarget; without this flag the menu would hide before the click.
  const pointerInside = useRef(false);
  const close = () => {
    setOpen(false);
  };

  // A press has ended (inside or outside): the blur it caused is already handled.
  // Always on, because the press that opens the menu starts while it is closed.
  useEffect(() => {
    const onPointerUp = () => {
      pointerInside.current = false;
    };
    document.addEventListener('pointerup', onPointerUp);
    return () => {
      document.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (wrapRef.current && event.target instanceof Node && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div
      className="ah-r"
      ref={wrapRef}
      onPointerDown={() => {
        pointerInside.current = true;
      }}
      onPointerCancel={() => {
        pointerInside.current = false;
      }}
      onBlur={(event) => {
        // A press inside the menu area is not "focus leaving": outside presses are handled by the
        // document pointerdown listener.
        if (pointerInside.current) return;
        // Close when keyboard focus leaves the button and the menu (also when it leaves the page content).
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="ibtn ibtn-o"
        aria-label={t('ui.nav.menu')}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        <Icon name="menu" />
      </button>
      <ul className="menu" id={menuId} hidden={!open}>
        <li>
          <Link to="/settings" onClick={close}>
            <Icon name="settings" />
            {t('ui.nav.settings')}
          </Link>
        </li>
        <li>
          <Link to="/account" onClick={close}>
            <Icon name="user" />
            {t('ui.nav.account')}
          </Link>
        </li>
        <li>
          <button
            type="button"
            className="menu-btn"
            onClick={() => {
              close();
              setFeedback(true);
            }}
          >
            <Icon name="chat" />
            {t('ui.nav.feedback')}
          </button>
        </li>
      </ul>
      {feedback && (
        <FeedbackDialog
          onClose={() => {
            setFeedback(false);
            buttonRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
