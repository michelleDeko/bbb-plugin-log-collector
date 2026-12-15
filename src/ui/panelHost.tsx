import * as React from 'react';
import * as ReactDOM from 'react-dom/client';

/**
 * Renders the panel into an own container appended to document.body instead
 * of the SDK's FloatingWindow. Reason: BBB renders floating windows inside
 * `#app`, which is a stacking context pinned to `z-index: 1000 !important`,
 * while BBB's modals - including the overlay shown when the connection is
 * lost - are body-level portals at z-index 1001-1003. A floating window can
 * therefore never be clicked while that overlay is up, which is exactly the
 * moment this panel matters. A body-level container above the modal layer
 * stays clickable. (We only add our own element; BBB's DOM is untouched.)
 */

const PANEL_Z_INDEX = '1060';

// A stylesheet because inline styles cannot hold media queries. The phone
// query is BBB's own (hasPhoneDimentions in its breakpoints). The safe-area
// insets matter because BBB draws under the notch (viewport-fit=cover).
const HOST_CSS = `
  .bbb-log-collection-host {
    --panel-top: 140px;
    --panel-gap: 16px;
    position: fixed;
    top: var(--panel-top);
    right: calc(var(--panel-gap) + env(safe-area-inset-right, 0px));
    box-sizing: border-box;
    width: min(372px, calc(100vw - 2 * var(--panel-gap)));
    max-height: calc(100vh - var(--panel-top) - var(--panel-gap));
    max-height: calc(100dvh - var(--panel-top) - var(--panel-gap) - env(safe-area-inset-bottom, 0px));
    overflow-y: auto;
    overscroll-behavior: contain;
    background: #ffffff;
    border-radius: 8px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  }
  @media only screen and (max-width: 479px) {
    .bbb-log-collection-host {
      --panel-top: 72px;
      --panel-gap: 8px;
      width: calc(100vw - 2 * var(--panel-gap));
    }
    /* The automatic panel stays below BBB's toasts, which start at 72px. */
    .bbb-log-collection-host:has([role="alert"]) { --panel-top: 140px; }
  }
  @media only screen and (max-height: 479px) {
    .bbb-log-collection-host, .bbb-log-collection-host:has([role="alert"]) {
      --panel-top: 8px;
      --panel-gap: 8px;
      width: min(480px, calc(100vw - 2 * var(--panel-gap)));
    }
  }
`;

let container: HTMLDivElement | null = null;
let root: ReactDOM.Root | null = null;

export function renderPanel(element: React.ReactElement): void {
  if (!container) {
    container = document.createElement('div');
    container.setAttribute('data-test', 'logCollectionPanel');
    container.className = 'bbb-log-collection-host';
    container.style.zIndex = PANEL_Z_INDEX;
    document.body.appendChild(container);
  }
  if (!root) {
    root = ReactDOM.createRoot(container);
  }
  root.render(
    <>
      <style>{HOST_CSS}</style>
      {element}
    </>,
  );
}

export function removePanel(): void {
  if (root) {
    root.unmount();
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
}
