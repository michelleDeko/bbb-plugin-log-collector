import * as React from 'react';
import { useEffect, useRef } from 'react';

export type PanelMode = 'disconnect' | 'consent';

export interface PanelStrings {
  disconnectTitle: string;
  disconnectBody: string;
  disconnectDownload: string;
  dismiss: string;
  dontShowAgain: string;
  consentTitle: string;
  consentIntro: string;
  consentItems: string[];
  consentNote: string;
  consentConfirm: string;
  consentCancel: string;
}

interface DisconnectPanelProps {
  mode: PanelMode;
  strings: PanelStrings;
  onRequestDownload: () => void;
  onConfirmDownload: () => void;
  onClose: () => void;
  onDontShowAgain: () => void;
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    boxSizing: 'border-box',
    padding: '16px 16px 0',
    fontSize: 14,
    lineHeight: 1.45,
    color: '#1c1c1e',
    fontFamily: 'inherit',
  },
  title: {
    margin: '0 0 8px 0',
    fontSize: 15,
    fontWeight: 600,
  },
  body: {
    margin: '0 0 12px 0',
  },
  lastBody: {
    margin: 0,
  },
  list: {
    margin: '0 0 12px 0',
    paddingLeft: 20,
  },
  note: {
    margin: 0,
    fontSize: 13,
    color: '#3c3c43',
  },
  // Stays in view while the text above scrolls on small screens.
  buttonRow: {
    position: 'sticky',
    bottom: 0,
    padding: '12px 0 16px',
    background: '#ffffff',
    display: 'flex',
    gap: 8,
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
  },
  primaryButton: {
    background: '#0a5cad',
    color: '#ffffff',
    border: '1px solid #0a5cad',
    borderRadius: 4,
    padding: '8px 12px',
    fontSize: 14,
    cursor: 'pointer',
  },
  secondaryButton: {
    background: '#ffffff',
    color: '#1c1c1e',
    border: '1px solid #6b6b6b',
    borderRadius: 4,
    padding: '8px 12px',
    fontSize: 14,
    cursor: 'pointer',
  },
  // Link-styled but still a real, focusable button (underline keeps it
  // recognizable as interactive without relying on color alone).
  quietButton: {
    background: 'transparent',
    color: '#3c3c43',
    border: 'none',
    padding: '8px 0',
    fontSize: 13,
    cursor: 'pointer',
    textDecoration: 'underline',
    marginRight: 'auto',
  },
};

// Inline styles cannot express :focus or media queries. The outline keeps the
// keyboard focus visible (WCAG 2.4.7); 44px is the touch target size of BBB's
// own buttons. !important because the base styles are inline.
const PANEL_CSS = `
  .bbb-log-collection-panel button:focus-visible {
    outline: 3px solid #0a5cad;
    outline-offset: 2px;
  }
  @media (pointer: coarse), only screen and (max-width: 479px) {
    .bbb-log-collection-panel button {
      min-height: 44px;
      font-size: 16px !important;
    }
  }
  @media only screen and (max-width: 479px) {
    .bbb-log-collection-panel { font-size: 16px !important; }
    .bbb-log-collection-panel h2 { font-size: 18px !important; }
    .bbb-log-collection-buttons {
      flex-direction: column;
      flex-wrap: nowrap !important;
    }
    .bbb-log-collection-buttons button {
      width: 100%;
      margin: 0 !important;
    }
  }
  /* The line shows that the text goes on behind the pinned buttons. */
  @media only screen and (max-width: 479px), only screen and (max-height: 479px) {
    .bbb-log-collection-buttons {
      margin: 12px -16px 0;
      padding: 12px 16px 16px !important;
      border-top: 1px solid #c7c7cc;
    }
  }
  /* Too low for pinned buttons, e.g. at 400% browser zoom. */
  @media only screen and (max-height: 300px) {
    .bbb-log-collection-buttons { position: static !important; }
  }
`;

/**
 * Content of the plugin's floating window. Two modes:
 *  - "disconnect": shown automatically when a disconnect was detected,
 *    offering to create the log archive (announced via role="alert").
 *  - "consent": GDPR notice that must be confirmed before any download.
 */
export function DisconnectPanel({
  mode, strings, onRequestDownload, onConfirmDownload, onClose, onDontShowAgain,
}: DisconnectPanelProps): React.ReactElement {
  const primaryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // The consent dialog is always user-initiated, so moving focus to its
    // primary action is expected; the disconnect alert must not steal focus.
    if (mode === 'consent') {
      // Without scrolling, so a long notice still starts at its top.
      primaryRef.current?.focus({ preventScroll: true });
    }
  }, [mode]);

  if (mode === 'consent') {
    return (
      <div
        className="bbb-log-collection-panel"
        style={styles.container}
        role="dialog"
        aria-labelledby="bbb-log-collection-consent-title"
      >
        <style>{PANEL_CSS}</style>
        <h2 id="bbb-log-collection-consent-title" style={styles.title}>{strings.consentTitle}</h2>
        <p style={styles.body}>{strings.consentIntro}</p>
        <ul style={styles.list}>
          {strings.consentItems.map((item) => <li key={item}>{item}</li>)}
        </ul>
        <p style={styles.note}>{strings.consentNote}</p>
        <div className="bbb-log-collection-buttons" style={styles.buttonRow}>
          <button type="button" style={styles.secondaryButton} onClick={onClose}>
            {strings.consentCancel}
          </button>
          <button type="button" style={styles.primaryButton} onClick={onConfirmDownload} ref={primaryRef}>
            {strings.consentConfirm}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bbb-log-collection-panel" style={styles.container} role="alert">
      <style>{PANEL_CSS}</style>
      <h2 style={styles.title}>{strings.disconnectTitle}</h2>
      <p style={styles.lastBody}>{strings.disconnectBody}</p>
      <div className="bbb-log-collection-buttons" style={styles.buttonRow}>
        <button type="button" style={styles.quietButton} onClick={onDontShowAgain}>
          {strings.dontShowAgain}
        </button>
        <button type="button" style={styles.secondaryButton} onClick={onClose}>
          {strings.dismiss}
        </button>
        <button type="button" style={styles.primaryButton} onClick={onRequestDownload}>
          {strings.disconnectDownload}
        </button>
      </div>
    </div>
  );
}
