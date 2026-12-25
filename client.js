(() => {
  // shared.js
  var PLUGIN_NAME = "dsh-arcgis-services-viewer";
  var API_PREFIX = "/api/dsh-arcgis-services-viewer";
  var RUNTIME_PATH = `${API_PREFIX}/runtime/index.html`;

  // src/styles.js
  var BASE_CSS = `
.dsh-arcgis-overlay,
.dsh-arcgis-overlay * {
  box-sizing: border-box;
}
.dsh-arcgis-overlay {
  position: absolute;
  inset: 0;
  z-index: 50;
  display: flex;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-base, #ffffff);
}
.dsh-arcgis-overlay-body {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.dsh-arcgis-workbench {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--dsw-alias-bg-base, #ffffff);
  font-family: inherit;
}
.dsh-arcgis-topbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 50px;
  padding: 0 14px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  background: var(--dsw-alias-bg-layer-1, #f9fafb);
}
.dsh-arcgis-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: none;
}
.dsh-arcgis-brand-mark {
  display: grid;
  flex: none;
  width: 28px;
  height: 28px;
  place-items: center;
  color: var(--dsw-alias-brand-primary, #2563eb);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 24%, transparent);
  border-radius: 8px;
}
.dsh-arcgis-brand-title {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.dsh-arcgis-brand-sub {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  white-space: nowrap;
}
.dsh-arcgis-topbar-meta {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-arcgis-topbar-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}
.dsh-arcgis-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: transparent;
  border: 1px solid var(--dsw-alias-border-l2, #d1d5db);
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dsh-arcgis-btn:hover {
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.05));
}
.dsh-arcgis-btn-primary {
  color: #ffffff;
  background: var(--dsw-alias-brand-primary, #2563eb);
  border-color: transparent;
}
.dsh-arcgis-btn-primary:hover {
  filter: brightness(1.05);
  background: var(--dsw-alias-brand-primary, #2563eb);
}
.dsh-arcgis-btn-danger {
  color: #b91c1c;
  border-color: #fecaca;
}
.dsh-arcgis-body {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.dsh-arcgis-sidebar {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 250px;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  border-right: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  background: var(--dsw-alias-bg-layer-1, #f9fafb);
}
.dsh-arcgis-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 4px 2px 6px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.dsh-arcgis-section-head + .dsh-arcgis-section-head {
  margin-top: 14px;
}
.dsh-arcgis-view-list,
.dsh-arcgis-layer-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dsh-arcgis-view-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  padding: 6px 8px;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.dsh-arcgis-view-item:hover {
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.05));
}
.dsh-arcgis-view-item[data-active='true'] {
  background: var(--dsw-alias-bg-base, #ffffff);
  border-color: var(--dsw-alias-border-l2, #d1d5db);
  font-weight: 600;
}
.dsh-arcgis-view-count {
  flex: none;
  color: var(--dsw-alias-label-secondary, #6b7280);
  font-size: 10px;
  font-weight: 400;
}
.dsh-arcgis-layer-item {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 6px 8px;
  background: var(--dsw-alias-bg-base, #ffffff);
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 6px;
}
.dsh-arcgis-layer-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dsh-arcgis-layer-title {
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-arcgis-layer-kind {
  color: var(--dsw-alias-label-secondary, #6b7280);
  font-size: 10.5px;
}
.dsh-arcgis-layer-remove {
  flex: none;
  width: 20px;
  height: 20px;
  padding: 0;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: transparent;
  border: 0;
  border-radius: 4px;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.dsh-arcgis-layer-remove:hover {
  color: #b91c1c;
  background: #fee2e2;
}
.dsh-arcgis-empty {
  padding: 6px 4px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  font-size: 11.5px;
  line-height: 1.5;
}
.dsh-arcgis-map-wrap {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background: #eceeec;
}
.dsh-arcgis-map-frame {
  width: 100%;
  height: 100%;
  border: 0;
  background: #eceeec;
}
.dsh-arcgis-map-placeholder {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  color: #6b7280;
  font-size: 12px;
}
.dsh-arcgis-banner {
  position: absolute;
  right: 12px;
  bottom: 12px;
  left: 12px;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid var(--dsw-alias-border-l2, #d1d5db);
  border-top: 2px solid #16a34a;
  border-radius: 6px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  font-size: 12px;
}
.dsh-arcgis-banner[data-kind='error'] {
  border-top-color: #dc2626;
}
.dsh-arcgis-banner[data-kind='info'] {
  border-top-color: #16a34a;
}
.dsh-arcgis-banner[hidden] {
  display: none;
}
.dsh-arcgis-launcher {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: transparent;
  border: 1px solid var(--dsw-alias-border-l2, #d1d5db);
  border-radius: 7px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dsh-arcgis-launcher:hover {
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.05));
}
.dsh-arcgis-fallback {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 24px;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-base, #ffffff);
}
.dsh-arcgis-fallback-card {
  max-width: 380px;
  padding: 18px 20px;
  border: 1px solid var(--dsw-alias-border-l2, #d1d5db);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
}
.dsh-arcgis-fallback-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.dsh-arcgis-menu-wrap {
  position: relative;
}
.dsh-arcgis-menu {
  position: absolute;
  top: 34px;
  right: 0;
  z-index: 20;
  min-width: 220px;
  max-height: 320px;
  overflow-y: auto;
  padding: 6px;
  background: var(--dsw-alias-bg-base, #ffffff);
  border: 1px solid var(--dsw-alias-border-l2, #d1d5db);
  border-radius: 8px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
}
.dsh-arcgis-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: transparent;
  border: 0;
  border-radius: 5px;
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.dsh-arcgis-menu-item:hover {
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.06));
}
.dsh-arcgis-menu-item[data-active='true'] {
  font-weight: 600;
}
.dsh-arcgis-menu-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
  padding: 4px 8px 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  font-size: 11.5px;
  font-weight: 600;
}
.dsh-arcgis-menu-check {
  font-size: 11px;
  font-weight: 400;
}
.dsh-arcgis-menu-note {
  padding: 4px 8px 6px;
  font-size: 11px;
}
.dsh-arcgis-modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 15;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(15, 23, 42, 0.32);
}
.dsh-arcgis-modal {
  display: flex;
  flex-direction: column;
  width: min(560px, 100%);
  max-height: 88%;
  overflow: hidden;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-base, #ffffff);
  border: 1px solid var(--dsw-alias-border-l2, #d1d5db);
  border-radius: 10px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22);
}
.dsh-arcgis-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  font-size: 13px;
  font-weight: 600;
}
.dsh-arcgis-modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  padding: 14px 16px;
  overflow-y: auto;
}
.dsh-arcgis-modal-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
}
.dsh-arcgis-tabs {
  display: flex;
  gap: 4px;
  padding: 3px;
  background: var(--dsw-alias-bg-layer-1, #f3f4f6);
  border-radius: 7px;
}
.dsh-arcgis-tab {
  flex: 1;
  height: 28px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: transparent;
  border: 0;
  border-radius: 5px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dsh-arcgis-tab[data-active='true'] {
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-base, #ffffff);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}
.dsh-arcgis-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
.dsh-arcgis-field label {
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-arcgis-field input,
.dsh-arcgis-field select,
.dsh-arcgis-field textarea {
  width: 100%;
  padding: 6px 8px;
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-base, #ffffff);
  border: 1px solid var(--dsw-alias-border-l2, #d1d5db);
  border-radius: 6px;
  font: inherit;
  font-size: 12px;
}
.dsh-arcgis-field textarea {
  min-height: 90px;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.dsh-arcgis-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dsh-arcgis-row > * {
  flex: 1;
  min-width: 120px;
}
.dsh-arcgis-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.dsh-arcgis-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: var(--dsw-alias-bg-layer-1, #f9fafb);
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 8px;
}
.dsh-arcgis-card-title {
  font-size: 12px;
  font-weight: 600;
}
.dsh-arcgis-muted {
  color: var(--dsw-alias-label-secondary, #6b7280);
  font-size: 11.5px;
  line-height: 1.5;
}
.dsh-arcgis-status {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary, #6b7280);
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-arcgis-status[data-error='true'] {
  color: #b91c1c;
}
.dsh-arcgis-layer-toggle {
  flex: none;
  width: 20px;
  height: 20px;
  padding: 0;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: transparent;
  border: 0;
  border-radius: 4px;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.dsh-arcgis-layer-toggle:hover {
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.06));
}
.dsh-arcgis-view-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.dsh-arcgis-view-row .dsh-arcgis-view-item {
  flex: 1;
  min-width: 0;
}
.dsh-arcgis-view-delete {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}
.dsh-arcgis-view-delete:hover {
  color: #b91c1c;
  background: #fee2e2;
}
.dsh-arcgis-badge {
  display: inline-block;
  padding: 1px 6px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: var(--dsw-alias-bg-layer-1, #f3f4f6);
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 999px;
  font-size: 10.5px;
}
/* Docked right-sidebar layout: GeoView-style view tabs and map panel. */
.dsh-arcgis-tab-root {
  display: flex;
  flex: 1;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.dsh-arcgis-tab-root .dsh-arcgis-overlay-body {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
.dsh-arcgis-workbench {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.dsh-arcgis-viewbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  height: 38px;
  padding: 0 6px 0 8px;
  background: var(--dsw-alias-bg-layer-1, #f9fafb);
  border-bottom: 1px solid var(--dsw-alias-border-l2, #e5e7eb);
}
.dsh-arcgis-view-tabs {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.dsh-arcgis-view-tabs::-webkit-scrollbar {
  display: none;
}
.dsh-arcgis-view-tab {
  display: inline-flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 5px;
  min-width: 72px;
  max-width: 176px;
  height: 26px;
  padding: 0 4px 0 9px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 7px;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}
.dsh-arcgis-view-tab:hover {
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.05));
}
.dsh-arcgis-view-tab[data-active='true'] {
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-base, #ffffff);
  border-color: var(--dsw-alias-border-l2, #d1d5db);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}
.dsh-arcgis-view-tab-name {
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-arcgis-view-tab-kind {
  flex: none;
  padding: 0 4px;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: var(--dsw-alias-bg-layer-1, #f3f4f6);
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 500;
  line-height: 15px;
}
.dsh-arcgis-view-tab-close {
  display: inline-grid;
  flex: none;
  width: 18px;
  height: 18px;
  padding: 0;
  place-items: center;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: transparent;
  border: 0;
  border-radius: 4px;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.dsh-arcgis-view-tab-close:hover:not(:disabled) {
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.08));
}
.dsh-arcgis-view-tab-close:disabled {
  opacity: 0.25;
  cursor: default;
}
.dsh-arcgis-tab-add {
  display: inline-grid;
  flex: none;
  width: 26px;
  height: 26px;
  padding: 0;
  place-items: center;
  color: var(--dsw-alias-label-secondary, #6b7280);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.dsh-arcgis-tab-add:hover {
  color: var(--dsw-alias-label-primary, #1f2937);
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.06));
}
.dsh-arcgis-viewbar-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}
.dsh-arcgis-btn-ghost {
  height: 26px;
  padding: 0 7px;
  border-color: transparent;
  font-size: 11.5px;
  white-space: nowrap;
}
.dsh-arcgis-btn-ghost:hover:not(:disabled) {
  background: var(--dsw-alias-bg-hover, rgba(0, 0, 0, 0.06));
}
.dsh-arcgis-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.dsh-arcgis-layers-menu {
  width: 290px;
  max-height: 360px;
}
.dsh-arcgis-layers-menu .dsh-arcgis-layer-item {
  margin-bottom: 4px;
  background: transparent;
}
.dsh-arcgis-layers-menu .dsh-arcgis-layer-item:last-child {
  margin-bottom: 0;
}
.dsh-arcgis-menu-item:disabled {
  opacity: 0.4;
  cursor: default;
}
.dsh-arcgis-menu-item-danger {
  color: #b91c1c;
}
.dsh-arcgis-context-backdrop {
  position: absolute;
  inset: 0;
  z-index: 30;
}
.dsh-arcgis-context-menu {
  position: absolute;
  top: auto;
  right: auto;
  z-index: 31;
  min-width: 150px;
}
.dsh-arcgis-settings-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  min-width: 0;
}
.dsh-arcgis-settings-status {
  padding: 8px 10px;
  background: var(--dsw-alias-bg-layer-1, #f9fafb);
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 6px;
}
.dsh-arcgis-settings-status[data-error='true'] {
  color: #b91c1c;
}
.dsh-arcgis-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dsh-arcgis-portal-row {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 34px 8px 10px;
  background: var(--dsw-alias-bg-layer-1, #f9fafb);
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 7px;
}
.dsh-arcgis-portal-row[data-active='true'] {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
}
.dsh-arcgis-portal-head {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  min-width: 0;
}
.dsh-arcgis-portal-more {
  position: absolute;
  top: 5px;
  right: 5px;
}
.dsh-arcgis-portal-more .dsh-arcgis-menu {
  top: 28px;
  right: 0;
  min-width: 140px;
}
.dsh-arcgis-portal-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
}
.dsh-arcgis-badge-active {
  color: var(--dsw-alias-brand-primary, #2563eb);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 40%, transparent);
}
`;

  // src/i18n.js
  var EN = {
    "\u5929\u5730\u56FE-\u77E2\u91CF\uFF08\u7403\u9762\u58A8\u5361\u6258\uFF09": "Tianditu Vector (Web Mercator)",
    "\u5929\u5730\u56FE-\u77E2\u91CF\uFF08CGCS2000\uFF09": "Tianditu Vector (CGCS2000)",
    "\u5929\u5730\u56FE-\u5F71\u50CF\uFF08\u7403\u9762\u58A8\u5361\u6258\uFF09": "Tianditu Imagery (Web Mercator)",
    "\u5929\u5730\u56FE-\u5F71\u50CF\uFF08CGCS2000\uFF09": "Tianditu Imagery (CGCS2000)",
    "\u5929\u5730\u56FE-\u5730\u5F62\uFF08\u7403\u9762\u58A8\u5361\u6258\uFF09": "Tianditu Terrain (Web Mercator)",
    "\u5929\u5730\u56FE-\u5730\u5F62\uFF08CGCS2000\uFF09": "Tianditu Terrain (CGCS2000)",
    "\u65E0\u5E95\u56FE": "No basemap",
    "\u5E95\u56FE": "Basemap",
    "\u5173\u95ED": "Close",
    "\u4FDD\u5B58": "Save",
    "\u53D6\u6D88": "Cancel",
    "\u5220\u9664": "Delete",
    "\u7F16\u8F91": "Edit",
    "\u5237\u65B0": "Refresh",
    "\u6807\u9898": "Title",
    "\u672A\u77E5": "Unknown",
    "\u767B\u5F55": "Sign in",
    "\u9000\u51FA\u767B\u5F55": "Sign out",
    "\u5DF2\u767B\u5F55": "Signed in",
    "\u672A\u767B\u5F55": "Not signed in",
    "\u672A\u914D\u7F6E": "Not configured",
    "\u672A\u9009\u62E9": "Not selected",
    "\u5728\u7EBF": "Online",
    "\u79BB\u7EBF": "Offline",
    "\u9700\u767B\u5F55": "Login required",
    "\u5F02\u5E38": "Error",
    "\u95E8\u6237": "Portal",
    "\u5F53\u524D\u95E8\u6237": "Current portal",
    "\u672A\u547D\u540D\u95E8\u6237": "Unnamed portal",
    "\u95E8\u6237\u64CD\u4F5C": "Portal actions",
    "{name} \u64CD\u4F5C": "Actions for {name}",
    "\u6DFB\u52A0\u95E8\u6237": "Add portal",
    "\u7F16\u8F91\u95E8\u6237": "Edit portal",
    "\u8BBE\u4E3A\u5F53\u524D\u95E8\u6237": "Set as current portal",
    "\u767B\u5F55\u8EAB\u4EFD\uFF1A{identity}": "Signed in as: {identity}",
    "\u672A\u586B\u5199\u7528\u6237\u540D": "No username",
    "\u8FD8\u6CA1\u6709\u4FDD\u5B58\u95E8\u6237\uFF1B\u70B9\u300C\u6DFB\u52A0\u95E8\u6237\u300D\u586B\u5199\u5730\u5740\u548C\u8D26\u53F7\u540E\u767B\u5F55\u3002": 'No portals saved yet. Click "Add portal" to enter the URL and account, then sign in.',
    "\u540D\u79F0\uFF08\u53EF\u9009\uFF09": "Name (optional)",
    "\u4F8B\u5982 GeoScene Enterprise": "e.g. GeoScene Enterprise",
    "\u95E8\u6237\u5730\u5740": "Portal URL",
    "\u7528\u6237\u540D": "Username",
    "\u5BC6\u7801": "Password",
    "\u5DF2\u4FDD\u5B58\uFF0C\u7559\u7A7A\u8868\u793A\u4E0D\u4FEE\u6539": "Saved; leave blank to keep unchanged",
    "\u767B\u5F55\u5BC6\u7801": "Password",
    "\u767B\u5F55\u5E76\u4FDD\u5B58": "Sign in and save",
    "\u5DF2\u767B\u5F55\u5E76\u4FDD\u5B58 Portal": "Signed in and saved portal",
    "\u5DF2\u4FDD\u5B58\u95E8\u6237": "Portal saved",
    "\u6B63\u5728\u5237\u65B0\u95E8\u6237\u72B6\u6001\u2026": "Refreshing portal status\u2026",
    "\u95E8\u6237\u72B6\u6001\u5DF2\u5237\u65B0": "Portal status refreshed",
    "\u8FD9\u4E2A\u95E8\u6237\u8FD8\u6CA1\u6709\u4FDD\u5B58\u5BC6\u7801\uFF0C\u8BF7\u8865\u5145\u5BC6\u7801\u540E\u767B\u5F55": "No password is saved for this portal. Edit it and enter a password to sign in.",
    "Portal \u5DF2\u767B\u5F55": "Portal signed in",
    "\u5DF2\u5207\u6362\u5230\u95E8\u6237\uFF1A{name}": "Switched to portal: {name}",
    "\u5DF2\u9000\u51FA\u767B\u5F55": "Signed out",
    "\u5220\u9664\u95E8\u6237\u300C{name}\u300D\uFF1F": 'Delete portal "{name}"?',
    "\u5DF2\u5220\u9664\u95E8\u6237": "Portal deleted",
    "\u64CD\u4F5C\u5931\u8D25\uFF1A{error}": "Operation failed: {error}",
    "\u8BFB\u53D6\u8BBE\u7F6E\u5931\u8D25\uFF1A{error}": "Failed to read settings: {error}",
    "\u8BF7\u7A0D\u5019\u2026": "Please wait\u2026",
    "\u63D2\u4EF6\u7248\u672C": "Plugin version",
    "{count} \u4E2A\u95E8\u6237 \xB7 \u5F53\u524D\uFF1A{name} \xB7 {state}": "{count} portals \xB7 Current: {name} \xB7 {state}",
    "\u5F53\u524D\u5B89\u88C5\u7684 ArcGIS \u670D\u52A1\u67E5\u770B\u5668\u7248\u672C\uFF1B\u5347\u7EA7\u5E76\u91CD\u542F\u540E\u4F1A\u5728\u8FD9\u91CC\u663E\u793A\u65B0\u7248\u672C\u3002": "Version of the installed ArcGIS services viewer. Upgrade and restart to show the new version here.",
    "\u767B\u5F55 ArcGIS Enterprise Portal \u540E\u4F7F\u7528\u5730\u56FE\u548C\u4E09\u7EF4\u670D\u52A1\u6570\u636E\u6E90\uFF1BPortal \u8D26\u53F7\u548C\u56FE\u5C42\u7684\u670D\u52A1\u51ED\u636E\u4EC5\u4FDD\u5B58\u5728\u672C\u5730\u3002": "Sign in to ArcGIS Enterprise Portal to use maps and 3D services. Portal accounts and layer credentials are stored locally only.",
    "\u5E95\u56FE\u8BBE\u7F6E\u5DF2\u4FDD\u5B58": "Basemap settings saved",
    "\u5DF2\u6062\u590D\u5185\u7F6E\u9ED8\u8BA4 Token": "Restored the built-in default token",
    "\u65B0\u89C6\u56FE\u9ED8\u8BA4\u5E95\u56FE": "Default basemap for new views",
    "\u9ED8\u8BA4\u5E95\u56FE": "Default basemap",
    "\u5929\u5730\u56FE\u6D4F\u89C8\u5668\u7AEF Token\uFF08\u7559\u7A7A\u4FDD\u6301\u5F53\u524D\uFF09": "Tianditu browser token (leave blank to keep current)",
    "\u5DF2\u914D\u7F6E\u81EA\u5B9A\u4E49 Token\uFF0C\u8F93\u5165\u65B0\u503C\u53EF\u66FF\u6362": "Custom token configured; enter a new value to replace it",
    "\u5F53\u524D\u4F7F\u7528\u5185\u7F6E\u9ED8\u8BA4 Token\uFF0C\u53EF\u9009\u586B\u81EA\u5B9A\u4E49 Token": "Using the built-in default token; optionally enter a custom token",
    "\u5DF2\u4F7F\u7528\u81EA\u5B9A\u4E49 Token": "Using a custom token",
    "\u4F7F\u7528\u5185\u7F6E\u9ED8\u8BA4 Token": "Using the built-in default token",
    "\u9ED8\u8BA4\u663E\u793A\u5929\u5730\u56FE\u6807\u6CE8": "Show Tianditu labels by default",
    "\u6062\u590D\u5185\u7F6E\u9ED8\u8BA4 Token": "Restore built-in default token",
    "\u4FDD\u5B58\u5E95\u56FE\u8BBE\u7F6E": "Save basemap settings",
    "\u914D\u7F6E ArcGIS Portal \u4E0E\u65B0\u89C6\u56FE\u9ED8\u8BA4\u5E95\u56FE\u3002\u4FDD\u5B58\u540E\u5DF2\u6253\u5F00\u7684\u5730\u56FE\u89C6\u56FE\u4F1A\u81EA\u52A8\u5237\u65B0 Portal \u8BA4\u8BC1\u3002": "Configure the ArcGIS Portal and the default basemap for new views. Saved portal changes refresh open map views automatically.",
    "\u6253\u5370\u51FA\u56FE": "Print / Export",
    "\u6B63\u5728\u751F\u6210\u56FE\u7247\u2026": "Generating image\u2026",
    "\u5DF2\u751F\u6210 {name}": "Generated {name}",
    "\u8F93\u51FA\u6587\u4EF6": "output file",
    "\u6253\u5370\u5931\u8D25\uFF1A{error}": "Print failed: {error}",
    "\u6B63\u5728\u51FA\u56FE\u2026": "Exporting\u2026",
    "\u5FEB\u901F\u51FA\u56FE": "Quick export",
    "\u9ED8\u8BA4\u4F7F\u7528\u89C6\u56FE\u540D\u79F0": "Defaults to the view name",
    "\u8F93\u51FA\u683C\u5F0F": "Output format",
    "PNG \u56FE\u7247": "PNG image",
    "JPG \u56FE\u7247": "JPG image",
    "PDF \u6587\u6863\uFF08\u56FE\u7247\u578B\uFF09": "PDF document (image-based)",
    "\u5FEB\u901F\u51FA\u56FE\u76F4\u63A5\u622A\u53D6\u5F53\u524D\u89C6\u56FE\u753B\u9762\uFF0C\u652F\u6301 PNG\u3001JPG \u548C\u56FE\u7247\u578B PDF\u3002": "Quick export captures the current view directly as PNG, JPG or image-based PDF.",
    "\u8BF7\u6C42\u5931\u8D25\uFF08HTTP {status}\uFF09": "Request failed (HTTP {status})",
    "\u91CD\u547D\u540D\u89C6\u56FE": "Rename view",
    "\u4FDD\u5B58\u4E2D\u2026": "Saving\u2026",
    "\u89C6\u56FE\u540D\u79F0": "View name",
    "\u8F93\u5165\u89C6\u56FE\u540D\u79F0": "Enter view name",
    "\u5730\u56FE\u8FD0\u884C\u65F6\u5C1A\u672A\u5C31\u7EEA": "Map runtime is not ready yet",
    "\u5730\u56FE\u8FD0\u884C\u65F6\u5730\u5740\u65E0\u6548": "Map runtime URL is invalid",
    "\u8FD0\u884C\u65F6\u547D\u4EE4\u8D85\u65F6\uFF1A{cmd}": "Runtime command timed out: {cmd}",
    "\u89C6\u56FE\u5DF2\u5207\u6362": "View switched",
    "ArcGIS \u8FD0\u884C\u65F6\u9519\u8BEF": "ArcGIS runtime error",
    "{id} \u6267\u884C\u5931\u8D25": "{id} failed",
    "\u6392\u7248\u51FA\u56FE\u6682\u672A\u542F\u7528\uFF0C\u8BF7\u4F7F\u7528\u5FEB\u901F\u51FA\u56FE": "Layout printing is not enabled yet; use quick export instead",
    "\u5730\u56FE\u8FD0\u884C\u65F6\u5728 {seconds} \u79D2\u5185\u672A\u5C31\u7EEA\uFF0C\u8BF7\u786E\u8BA4 ArcGIS \u9762\u677F\u5DF2\u6253\u5F00\u540E\u91CD\u8BD5": "The map runtime did not become ready within {seconds}s. Make sure the ArcGIS panel is open and try again.",
    "\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u89C6\u56FE": "No active view is available",
    "\u51FA\u56FE\u5B8C\u6210\uFF1A{name}{fallback}": "Export finished: {name}{fallback}",
    "\uFF08\u5DF2\u56DE\u9000\u622A\u56FE\uFF09": " (screenshot fallback)",
    "\u4E0D\u652F\u6301\u7684\u4EFB\u52A1\u7C7B\u578B\uFF1A{type}": "Unsupported job type: {type}",
    "\u4EFB\u52A1\u5931\u8D25\uFF1A{error}": "Task failed: {error}",
    "Portal \u5E95\u56FE\uFF08\u53EA\u8BFB\uFF09": "Portal basemap (read-only)",
    "\u5220\u9664\u89C6\u56FE\u300C{title}\u300D\uFF1F": 'Delete view "{title}"?',
    "\u5DF2\u5207\u6362\u5E95\u56FE\uFF1A{title}": "Basemap switched: {title}",
    "\u5DF2\u5207\u6362\u5E95\u56FE\uFF1A{title}\uFF0C\u89C6\u56FE\u5750\u6807\u7CFB\u5DF2\u8C03\u6574\u4E3A EPSG:{sr}": "Basemap switched: {title}; view spatial reference changed to EPSG:{sr}",
    "\u5DF2\u663E\u793A\u5E95\u56FE\u6807\u6CE8": "Basemap labels shown",
    "\u5DF2\u9690\u85CF\u5E95\u56FE\u6807\u6CE8": "Basemap labels hidden",
    "\u5DF2\u5237\u65B0\u89C6\u56FE": "View refreshed",
    "\u63A5\u53E3\u9519\u8BEF\uFF1A{error}": "Interface error: {error}",
    "\u89C6\u56FE\u5217\u8868": "View list",
    "{title}\n\u53F3\u952E\u53EF\u6253\u5370 / \u91CD\u547D\u540D / \u5220\u9664": "{title}\nRight-click to print, rename or delete",
    "\u672A\u547D\u540D\u89C6\u56FE": "Unnamed view",
    "\u53EA\u8BFB Portal Web Map / Web Scene": "Read-only Portal Web Map / Web Scene",
    "\u53EA\u8BFB": "Read-only",
    "\u5C40\u90E8": "Local",
    "\u81F3\u5C11\u4FDD\u7559\u4E00\u4E2A\u89C6\u56FE": "At least one view must be kept",
    "\u5220\u9664\u89C6\u56FE": "Delete view",
    "\u5173\u95ED\u89C6\u56FE {title}": "Close view {title}",
    "\u53EA\u8BFB Portal \u89C6\u56FE\u4E0D\u80FD\u4FEE\u6539\u5E95\u56FE": "Read-only Portal views cannot change basemaps",
    "\u5E95\u56FE\uFF1A{basemap}": "Basemap: {basemap}",
    "\u663E\u793A\u6807\u6CE8": "Show labels",
    "\u5F53\u524D\u4F7F\u7528 Portal \u5E95\u56FE\uFF1A{title}": "Using Portal basemap: {title}",
    "\u672A\u547D\u540D\u5E95\u56FE": "Unnamed basemap",
    "ArcGIS \u5730\u56FE": "ArcGIS map",
    "Vite \u8FD0\u884C\u65F6\u542F\u52A8\u5931\u8D25\uFF1A{error}": "Failed to start Vite runtime: {error}",
    "\u6B63\u5728\u542F\u52A8\u672C\u5730 Vite \u8FD0\u884C\u65F6\u2026": "Starting local Vite runtime\u2026",
    "\u6B63\u5728\u51C6\u5907\u89C6\u56FE\u2026": "Preparing view\u2026",
    "\u91CD\u65B0\u52A0\u8F7D": "Reload",
    "\u5237\u65B0\u89C6\u56FE": "Refresh view",
    "ArcGIS \u89C6\u56FE\u754C\u9762\u5F02\u5E38": "ArcGIS view UI error",
    "\u5730\u56FE\u670D\u52A1\u4ECD\u5728\u8FD0\u884C\uFF0C\u53EF\u4EE5\u91CD\u65B0\u6E32\u67D3\u8FD9\u4E2A\u9762\u677F\u3002": "The map service is still running. You can re-render this panel.",
    "\u91CD\u65B0\u6E32\u67D3": "Re-render",
    "\u9000\u51FA\u5DE5\u4F5C\u53F0": "Exit workbench"
  };
  var en = EN;
  var zh = Object.fromEntries(Object.keys(EN).map((key) => [key, key]));

  // src/plugin.js
  var NS = "dshArcgisViewer";
  var zh2 = {
    launcher: "ArcGIS",
    title: "ArcGIS \u670D\u52A1\u67E5\u770B\u5668",
    tab: "ArcGIS",
    settingsTitle: "ArcGIS \u670D\u52A1\u67E5\u770B\u5668",
    enter: "\u6253\u5F00 ArcGIS \u4FA7\u680F\u9762\u677F",
    exit: "\u9000\u51FA\u5DE5\u4F5C\u53F0",
    ...zh
  };
  var en2 = {
    launcher: "ArcGIS",
    title: "ArcGIS services viewer",
    tab: "ArcGIS",
    settingsTitle: "ArcGIS services viewer",
    enter: "Open ArcGIS side panel",
    exit: "Exit workbench",
    ...en
  };
  var translateText = (text) => text;
  function tr(text, vars) {
    const raw = String(text ?? "");
    let out = "";
    try {
      out = translateText(raw);
    } catch {
      out = raw;
    }
    if (typeof out !== "string" || !out) out = raw;
    if (vars) {
      for (const [key, value] of Object.entries(vars)) {
        out = out.split(`{${key}}`).join(value === void 0 || value === null ? "" : String(value));
      }
    }
    return out;
  }
  var BASEMAP_FALLBACKS = [
    { id: "tianditu-vec-w", title: "\u5929\u5730\u56FE-\u77E2\u91CF\uFF08\u7403\u9762\u58A8\u5361\u6258\uFF09" },
    { id: "tianditu-vec", title: "\u5929\u5730\u56FE-\u77E2\u91CF\uFF08CGCS2000\uFF09" },
    { id: "tianditu-img-w", title: "\u5929\u5730\u56FE-\u5F71\u50CF\uFF08\u7403\u9762\u58A8\u5361\u6258\uFF09" },
    { id: "tianditu-img", title: "\u5929\u5730\u56FE-\u5F71\u50CF\uFF08CGCS2000\uFF09" },
    { id: "tianditu-ter-w", title: "\u5929\u5730\u56FE-\u5730\u5F62\uFF08\u7403\u9762\u58A8\u5361\u6258\uFF09" },
    { id: "tianditu-ter", title: "\u5929\u5730\u56FE-\u5730\u5F62\uFF08CGCS2000\uFF09" },
    { id: "none", title: "\u65E0\u5E95\u56FE" }
  ];
  var React;
  var h;
  var OverlayBoundary = null;
  var commandSeq = 0;
  var TAB_ID = "dsh-arcgis-services-viewer/tab";
  var TAB_KIND = "dsh-arcgis-services-viewer";
  var tabTitleText = "ArcGIS";
  function normalizeRuntimeErrors(list) {
    return (Array.isArray(list) ? list : []).map((item) => {
      if (typeof item === "string") {
        const message2 = item.trim();
        return message2 ? { message: message2 } : null;
      }
      if (!item || typeof item !== "object") return null;
      const message = String(item.message || item.error || "").trim();
      if (!message) return null;
      return {
        ...item.key ? { key: String(item.key) } : {},
        ...item.title ? { title: String(item.title) } : {},
        ...item.stage ? { stage: String(item.stage) } : {},
        message,
        ...item.stack ? { stack: String(item.stack).slice(0, 1500) } : {}
      };
    }).filter(Boolean);
  }
  function normalizeRuntimeLogs(list) {
    return (Array.isArray(list) ? list : []).map((item) => String(item || "").trim().slice(0, 1e3)).filter(Boolean).slice(-30);
  }
  function formatRuntimeErrors(errors) {
    return normalizeRuntimeErrors(errors).map(
      (item) => `${item.title ? `${item.title}\uFF1A` : ""}${item.message}${item.stack ? `
${item.stack}` : ""}`
    ).join("\uFF1B");
  }
  function arcgisTabInSession(sidebar, sessionId = "") {
    if (!sidebar) return null;
    try {
      if (typeof sidebar.tabsIn === "function") {
        const target = sessionId || sidebar.mounted?.getSnapshot?.();
        if (target) {
          const tabs = sidebar.tabsIn(target);
          if (Array.isArray(tabs)) {
            const hit = tabs.find((tab) => tab && tab.kind === TAB_KIND && tab.id);
            if (hit) return hit;
          }
        }
      }
    } catch {
    }
    return null;
  }
  function ensureArcgisTabType(runtime) {
    const tabs = runtime?.get?.("sidebarRightTabs");
    if (!tabs || typeof tabs.register !== "function") return false;
    try {
      if (typeof tabs.get === "function" && tabs.get(TAB_KIND)) return true;
    } catch {
    }
    try {
      const dispose = tabs.register({
        id: TAB_ID,
        kind: TAB_KIND,
        title: () => tabTitleText
      });
      if (typeof runtime.effect === "function") runtime.effect(() => dispose);
      return true;
    } catch (err) {
      console.warn("[dsh-arcgis] could not register sidebar tab type", err);
      return false;
    }
  }
  function openArcgisPanel(runtime, sessionId) {
    ensureArcgisTabType(runtime);
    try {
      const sidebar = runtime?.sidebarRight;
      if (!sidebar) return false;
      const mounted = sidebar.mounted?.getSnapshot?.();
      const targetSession = sessionId || mounted || "";
      const existing = arcgisTabInSession(sidebar, targetSession);
      if (sessionId && mounted && mounted !== sessionId && typeof sidebar.openTabIn === "function") {
        sidebar.openTabIn(sessionId, TAB_KIND);
      } else if (existing) {
        try {
          sidebar.focus?.(existing.id);
        } catch {
          sidebar.openTab?.(TAB_KIND);
        }
      } else {
        sidebar.openTab(TAB_KIND);
      }
      if (typeof sidebar.isExpanded === "function" && !sidebar.isExpanded()) {
        sidebar.toggleExpanded();
      }
      return true;
    } catch (err) {
      console.warn("[dsh-arcgis] could not open sidebar panel", err);
      return false;
    }
  }
  function openArcgisSettings() {
    if (typeof document === "undefined") return;
    const selectSection = () => {
      const dialog = document.querySelector('[role="dialog"], dialog');
      if (!dialog) return false;
      const target = [...dialog.querySelectorAll("button")].find(
        (button) => /ArcGIS 服务查看器|ArcGIS services viewer/i.test(button.innerText || "")
      );
      if (!target) return false;
      target.click();
      return true;
    };
    if (selectSection()) return;
    try {
      const isMac = /mac/i.test(navigator.platform || "");
      const event = new KeyboardEvent("keydown", {
        key: ",",
        code: "Comma",
        ctrlKey: !isMac,
        metaKey: isMac,
        altKey: true,
        bubbles: true,
        cancelable: true
      });
      window.dispatchEvent(event);
    } catch {
    }
    setTimeout(selectSection, 220);
    setTimeout(selectSection, 700);
  }
  function requestOpenArcgisSettings() {
    try {
      window.dispatchEvent(new CustomEvent("dsh-arcgis-open-settings"));
    } catch {
    }
    openArcgisSettings();
  }
  async function api(path, options = {}, sessionId = "") {
    const init = { ...options, headers: { ...options.headers || {} } };
    if (init.body && !init.headers["content-type"]) {
      init.headers["content-type"] = "application/json";
    }
    if (sessionId) init.headers["x-dsh-arcgis-session"] = String(sessionId);
    const res = await fetch(`${API_PREFIX}${path}`, init);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || tr("\u8BF7\u6C42\u5931\u8D25\uFF08HTTP {status}\uFF09", { status: res.status }));
    }
    return data;
  }
  function safeFileName(value, fallback = "print") {
    return String(value || fallback).replace(/[\\/:*?"<>|]+/g, "_").trim().slice(0, 80) || fallback;
  }
  function makeCommandToken() {
    try {
      if (globalThis.crypto?.getRandomValues) {
        const bytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(bytes);
        return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      }
    } catch {
    }
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  }
  function downloadOutput(viewId, output, sessionId = "") {
    if (!output?.name) return;
    const anchor = document.createElement("a");
    const suffix = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    anchor.href = `${API_PREFIX}/views/${encodeURIComponent(viewId)}/outputs/${encodeURIComponent(output.name)}${suffix}`;
    anchor.download = output.name;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    setTimeout(() => anchor.remove(), 1e3);
  }
  function MapIcon({ size = 14 }) {
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.7,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true"
      },
      h("path", { d: "M9 3 3 6v15l6-3 6 3 6-3V3l-6 3-6-3Z" }),
      h("path", { d: "M9 3v15M15 6v15" })
    );
  }
  function ArcGisStyle() {
    return h("style", { "data-dsh-arcgis-services-viewer": "styles" }, BASE_CSS);
  }
  function Modal({ title, onClose, children, footer }) {
    return h(
      "div",
      {
        className: "dsh-arcgis-modal-backdrop",
        onMouseDown: (e) => {
          if (e.target === e.currentTarget) onClose?.();
        }
      },
      h(
        "div",
        { className: "dsh-arcgis-modal", role: "dialog", "aria-label": title },
        h(
          "div",
          { className: "dsh-arcgis-modal-head" },
          h("span", null, title),
          h("button", { type: "button", className: "dsh-arcgis-btn", onClick: onClose }, tr("\u5173\u95ED"))
        ),
        h("div", { className: "dsh-arcgis-modal-body" }, children),
        footer ? h("div", { className: "dsh-arcgis-modal-foot" }, footer) : null
      )
    );
  }
  function PrintDialog({ view, onClose, onSubmit, sessionId = "" }) {
    const [format, setFormat] = React.useState("png");
    const [title, setTitle] = React.useState(view?.title || "");
    const [busy, setBusy] = React.useState(false);
    const [status, setStatus] = React.useState("");
    const submit = async () => {
      if (busy) return;
      setBusy(true);
      setStatus(tr("\u6B63\u5728\u751F\u6210\u56FE\u7247\u2026"));
      try {
        const res = await onSubmit({
          format,
          title: title || view?.title || ""
        });
        setStatus(tr("\u5DF2\u751F\u6210 {name}", { name: res.output?.name || tr("\u8F93\u51FA\u6587\u4EF6") }));
        if (res.output) downloadOutput(view?.id, res.output, sessionId);
      } catch (err) {
        setStatus(tr("\u6253\u5370\u5931\u8D25\uFF1A{error}", { error: err?.message || err }));
      } finally {
        setBusy(false);
      }
    };
    return h(
      Modal,
      {
        title: tr("\u6253\u5370\u51FA\u56FE"),
        onClose,
        footer: [
          h(
            "button",
            { key: "cancel", type: "button", className: "dsh-arcgis-btn", onClick: onClose },
            tr("\u5173\u95ED")
          ),
          h(
            "button",
            {
              key: "submit",
              type: "button",
              className: "dsh-arcgis-btn dsh-arcgis-btn-primary",
              disabled: busy,
              onClick: submit
            },
            busy ? tr("\u6B63\u5728\u51FA\u56FE\u2026") : tr("\u5FEB\u901F\u51FA\u56FE")
          )
        ]
      },
      h(
        "div",
        { className: "dsh-arcgis-field" },
        h("label", null, tr("\u6807\u9898")),
        h("input", {
          value: title,
          onChange: (e) => setTitle(e.target.value),
          placeholder: tr("\u9ED8\u8BA4\u4F7F\u7528\u89C6\u56FE\u540D\u79F0")
        })
      ),
      h(
        "div",
        { className: "dsh-arcgis-field" },
        h("label", null, tr("\u8F93\u51FA\u683C\u5F0F")),
        h(
          "select",
          { value: format, onChange: (e) => setFormat(e.target.value) },
          h("option", { key: "png", value: "png" }, tr("PNG \u56FE\u7247")),
          h("option", { key: "jpg", value: "jpg" }, tr("JPG \u56FE\u7247")),
          h("option", { key: "pdf", value: "pdf" }, tr("PDF \u6587\u6863\uFF08\u56FE\u7247\u578B\uFF09"))
        )
      ),
      h(
        "div",
        { className: "dsh-arcgis-muted" },
        tr("\u5FEB\u901F\u51FA\u56FE\u76F4\u63A5\u622A\u53D6\u5F53\u524D\u89C6\u56FE\u753B\u9762\uFF0C\u652F\u6301 PNG\u3001JPG \u548C\u56FE\u7247\u578B PDF\u3002")
      ),
      status ? h(
        "div",
        { className: "dsh-arcgis-muted", "data-error": String(/失败|fail/i.test(status)) },
        status
      ) : null
    );
  }
  function SettingsPanel({ onChanged }) {
    const [config, setConfig] = React.useState(null);
    const [pluginVersion, setPluginVersion] = React.useState("");
    const [basemaps, setBasemaps] = React.useState(BASEMAP_FALLBACKS);
    const [status, setStatus] = React.useState("");
    const [portalFormOpen, setPortalFormOpen] = React.useState(false);
    const [editingPortalId, setEditingPortalId] = React.useState("");
    const [portalForm, setPortalForm] = React.useState({
      name: "",
      url: "",
      username: "",
      password: "",
      hasPassword: false
    });
    const [portalMenuId, setPortalMenuId] = React.useState("");
    const [healthById, setHealthById] = React.useState({});
    const [viewerForm, setViewerForm] = React.useState({
      defaultBasemap: "none",
      defaultLabels: true,
      tiandituToken: ""
    });
    const reload = React.useCallback(async () => {
      try {
        const [cfg, bm] = await Promise.all([
          api("/config"),
          api("/basemaps").catch(() => null)
        ]);
        const next = cfg.config;
        setConfig(next);
        setPluginVersion(String(cfg.version || "").trim());
        if (bm?.basemaps?.length) setBasemaps(bm.basemaps);
        setViewerForm({
          defaultBasemap: next?.viewer?.defaultBasemap || "none",
          defaultLabels: next?.viewer?.defaultLabels !== false,
          tiandituToken: ""
        });
      } catch (err) {
        setStatus(tr("\u8BFB\u53D6\u8BBE\u7F6E\u5931\u8D25\uFF1A{error}", { error: err?.message || err }));
      }
    }, []);
    React.useEffect(() => {
      reload();
    }, [reload]);
    const act = async (fn, successText) => {
      setStatus(tr("\u8BF7\u7A0D\u5019\u2026"));
      try {
        await fn();
        setStatus(tr(successText));
        await reload();
        onChanged?.();
        try {
          window.dispatchEvent(new CustomEvent("dsh-arcgis-config-changed"));
        } catch {
        }
      } catch (err) {
        setStatus(tr("\u64CD\u4F5C\u5931\u8D25\uFF1A{error}", { error: err?.message || err }));
      }
    };
    const openAddPortal = () => {
      setEditingPortalId("");
      setPortalForm({ name: "", url: "", username: "", password: "", hasPassword: false });
      setPortalFormOpen(true);
      setPortalMenuId("");
      setStatus("");
    };
    const openEditPortal = (portal) => {
      setEditingPortalId(portal.id);
      setPortalForm({
        name: portal.name && portal.name !== portal.url ? portal.name : "",
        url: portal.url || "",
        username: portal.username || "",
        password: "",
        hasPassword: Boolean(portal.hasPassword)
      });
      setPortalFormOpen(true);
      setPortalMenuId("");
      setStatus("");
    };
    const closePortalForm = () => {
      setPortalFormOpen(false);
      setEditingPortalId("");
      setPortalForm({ name: "", url: "", username: "", password: "", hasPassword: false });
      setStatus("");
    };
    const portalPayload = () => ({
      ...editingPortalId ? { id: editingPortalId } : {},
      name: portalForm.name.trim(),
      url: portalForm.url.trim(),
      username: portalForm.username.trim(),
      password: portalForm.password
    });
    const portalAct = async (fn, successText, after) => {
      setStatus(tr("\u8BF7\u7A0D\u5019\u2026"));
      try {
        await fn();
        await reload();
        onChanged?.();
        try {
          window.dispatchEvent(new CustomEvent("dsh-arcgis-config-changed"));
        } catch {
        }
        after?.();
        setStatus(tr(successText));
      } catch (err) {
        setStatus(tr("\u64CD\u4F5C\u5931\u8D25\uFF1A{error}", { error: err?.message || err }));
      }
    };
    const submitPortalSignIn = () => portalAct(
      () => api("/portal/sign-in", {
        method: "POST",
        body: JSON.stringify({
          ...portalPayload(),
          makeActive: !config?.activePortal || editingPortalId === config?.activePortal
        })
      }),
      "\u5DF2\u767B\u5F55\u5E76\u4FDD\u5B58 Portal",
      closePortalForm
    );
    const submitPortalSave = () => portalAct(
      () => api("/portal/save", {
        method: "POST",
        body: JSON.stringify(portalPayload())
      }),
      "\u5DF2\u4FDD\u5B58\u95E8\u6237",
      closePortalForm
    );
    const refreshPortalHealth = async () => {
      setPortalMenuId("");
      setStatus(tr("\u6B63\u5728\u5237\u65B0\u95E8\u6237\u72B6\u6001\u2026"));
      try {
        const res = await api("/portal/check", { method: "POST", body: JSON.stringify({}) });
        setHealthById(res.health || {});
        setStatus(tr("\u95E8\u6237\u72B6\u6001\u5DF2\u5237\u65B0"));
      } catch (err) {
        setStatus(tr("\u64CD\u4F5C\u5931\u8D25\uFF1A{error}", { error: err?.message || err }));
      }
    };
    const signInExistingPortal = (portal) => {
      setPortalMenuId("");
      if (!portal.hasPassword) {
        openEditPortal(portal);
        setStatus(tr("\u8FD9\u4E2A\u95E8\u6237\u8FD8\u6CA1\u6709\u4FDD\u5B58\u5BC6\u7801\uFF0C\u8BF7\u8865\u5145\u5BC6\u7801\u540E\u767B\u5F55"));
        return;
      }
      portalAct(
        () => api("/portal/sign-in", {
          method: "POST",
          body: JSON.stringify({
            id: portal.id,
            url: portal.url,
            username: portal.username,
            password: "",
            makeActive: portal.id === config?.activePortal
          })
        }),
        "Portal \u5DF2\u767B\u5F55",
        closePortalForm
      );
    };
    const activateExistingPortal = (portal) => {
      setPortalMenuId("");
      portalAct(
        () => api("/portal/activate", {
          method: "POST",
          body: JSON.stringify({ portalId: portal.id })
        }),
        tr("\u5DF2\u5207\u6362\u5230\u95E8\u6237\uFF1A{name}", { name: portal.name || portal.url })
      );
    };
    const signOutExistingPortal = (portal) => {
      setPortalMenuId("");
      portalAct(
        () => api("/portal/sign-out", {
          method: "POST",
          body: JSON.stringify({ portalId: portal.id })
        }),
        "\u5DF2\u9000\u51FA\u767B\u5F55"
      );
    };
    const removeExistingPortal = (portal) => {
      setPortalMenuId("");
      if (typeof window.confirm === "function" && !window.confirm(tr("\u5220\u9664\u95E8\u6237\u300C{name}\u300D\uFF1F", { name: portal.name || portal.url }))) {
        return;
      }
      portalAct(
        () => api("/portal/remove", {
          method: "POST",
          body: JSON.stringify({ portalId: portal.id })
        }),
        "\u5DF2\u5220\u9664\u95E8\u6237",
        () => {
          if (editingPortalId === portal.id) closePortalForm();
        }
      );
    };
    const saveViewer = () => act(
      () => api("/config/viewer", {
        method: "POST",
        body: JSON.stringify({
          defaultBasemap: viewerForm.defaultBasemap,
          defaultLabels: viewerForm.defaultLabels,
          ...viewerForm.tiandituToken.trim() ? { tiandituToken: viewerForm.tiandituToken.trim() } : {}
        })
      }),
      "\u5E95\u56FE\u8BBE\u7F6E\u5DF2\u4FDD\u5B58"
    );
    const clearTiandituToken = () => act(
      () => api("/config/viewer", {
        method: "POST",
        body: JSON.stringify({ clearTiandituToken: true })
      }),
      "\u5DF2\u6062\u590D\u5185\u7F6E\u9ED8\u8BA4 Token"
    );
    const portals = config?.portals || [];
    return h(
      React.Fragment,
      null,
      status ? h(
        "div",
        { className: "dsh-arcgis-settings-status", "data-error": String(/失败|fail/i.test(status)) },
        status
      ) : null,
      h(
        "div",
        { className: "dsh-arcgis-card" },
        h(
          "div",
          { className: "dsh-arcgis-card-head" },
          h("div", { className: "dsh-arcgis-card-title" }, tr("\u63D2\u4EF6\u7248\u672C")),
          h(
            "span",
            { className: "dsh-arcgis-muted" },
            pluginVersion ? `v${pluginVersion}` : tr("\u672A\u77E5")
          )
        ),
        h(
          "div",
          { className: "dsh-arcgis-muted" },
          tr("\u5F53\u524D\u5B89\u88C5\u7684 ArcGIS \u670D\u52A1\u67E5\u770B\u5668\u7248\u672C\uFF1B\u5347\u7EA7\u5E76\u91CD\u542F\u540E\u4F1A\u5728\u8FD9\u91CC\u663E\u793A\u65B0\u7248\u672C\u3002")
        )
      ),
      h(
        "div",
        { className: "dsh-arcgis-card" },
        h(
          "div",
          { className: "dsh-arcgis-card-head" },
          h("div", { className: "dsh-arcgis-card-title" }, tr("\u95E8\u6237")),
          h(
            "span",
            { className: "dsh-arcgis-muted" },
            portals.length ? tr("{count} \u4E2A\u95E8\u6237 \xB7 \u5F53\u524D\uFF1A{name} \xB7 {state}", {
              count: portals.length,
              name: portals.find((portal) => portal.id === config?.activePortal)?.name || portals.find((portal) => portal.id === config?.activePortal)?.url || tr("\u672A\u9009\u62E9"),
              state: portals.find((portal) => portal.id === config?.activePortal)?.signedIn ? tr("\u5DF2\u767B\u5F55") : tr("\u672A\u767B\u5F55")
            }) : tr("\u672A\u914D\u7F6E")
          )
        ),
        h(
          "div",
          { className: "dsh-arcgis-muted" },
          tr("\u767B\u5F55 ArcGIS Enterprise Portal \u540E\u4F7F\u7528\u5730\u56FE\u548C\u4E09\u7EF4\u670D\u52A1\u6570\u636E\u6E90\uFF1BPortal \u8D26\u53F7\u548C\u56FE\u5C42\u7684\u670D\u52A1\u51ED\u636E\u4EC5\u4FDD\u5B58\u5728\u672C\u5730\u3002")
        ),
        h(
          "div",
          { className: "dsh-arcgis-row" },
          h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-btn",
              style: { flex: "none" },
              onClick: openAddPortal
            },
            tr("\u6DFB\u52A0\u95E8\u6237")
          ),
          h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-btn",
              style: { flex: "none" },
              onClick: refreshPortalHealth
            },
            tr("\u5237\u65B0")
          )
        ),
        portals.length ? portals.map((portal) => {
          const health = healthById[portal.id];
          const healthText = health ? tr(
            { online: "\u5728\u7EBF", offline: "\u79BB\u7EBF", "auth-required": "\u9700\u767B\u5F55", error: "\u5F02\u5E38" }[health.status] || health.status
          ) : "";
          return h(
            "div",
            {
              key: portal.id,
              className: "dsh-arcgis-portal-row",
              "data-active": String(portal.id === config?.activePortal)
            },
            h(
              "div",
              { className: "dsh-arcgis-portal-head" },
              h(
                "span",
                { className: "dsh-arcgis-layer-title", title: portal.url || portal.name || "" },
                portal.url || portal.name || tr("\u672A\u547D\u540D\u95E8\u6237")
              ),
              portal.id === config?.activePortal ? h("span", { className: "dsh-arcgis-badge dsh-arcgis-badge-active" }, tr("\u5F53\u524D\u95E8\u6237")) : null,
              h(
                "span",
                { className: "dsh-arcgis-badge" },
                portal.signedIn ? tr("\u5DF2\u767B\u5F55") : tr("\u672A\u767B\u5F55")
              ),
              healthText ? h(
                "span",
                {
                  className: "dsh-arcgis-badge",
                  title: health?.error || "",
                  "data-state": health?.status || ""
                },
                healthText
              ) : null
            ),
            h(
              "div",
              { className: "dsh-arcgis-muted" },
              [
                tr("\u767B\u5F55\u8EAB\u4EFD\uFF1A{identity}", {
                  identity: portal.fullName || portal.username || tr("\u672A\u586B\u5199\u7528\u6237\u540D")
                }),
                portal.name && portal.name !== portal.url ? portal.name : ""
              ].filter(Boolean).join(" \xB7 ")
            ),
            h(
              "div",
              { className: "dsh-arcgis-menu-wrap dsh-arcgis-portal-more" },
              h(
                "button",
                {
                  type: "button",
                  className: "dsh-arcgis-btn dsh-arcgis-btn-ghost",
                  title: tr("\u95E8\u6237\u64CD\u4F5C"),
                  "aria-label": tr("{name} \u64CD\u4F5C", { name: portal.name || portal.url }),
                  "aria-haspopup": "menu",
                  onClick: () => setPortalMenuId((current) => current === portal.id ? "" : portal.id)
                },
                "\u22EF"
              ),
              portalMenuId === portal.id ? h(
                "div",
                { className: "dsh-arcgis-menu", role: "menu" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-arcgis-menu-item",
                    onClick: () => openEditPortal(portal)
                  },
                  tr("\u7F16\u8F91")
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-arcgis-menu-item",
                    disabled: portal.id === config?.activePortal,
                    onClick: () => activateExistingPortal(portal)
                  },
                  tr("\u8BBE\u4E3A\u5F53\u524D\u95E8\u6237")
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-arcgis-menu-item",
                    onClick: () => portal.signedIn ? signOutExistingPortal(portal) : signInExistingPortal(portal)
                  },
                  portal.signedIn ? tr("\u9000\u51FA\u767B\u5F55") : tr("\u767B\u5F55")
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-arcgis-menu-item dsh-arcgis-menu-item-danger",
                    onClick: () => removeExistingPortal(portal)
                  },
                  tr("\u5220\u9664")
                )
              ) : null
            )
          );
        }) : h(
          "div",
          { className: "dsh-arcgis-empty" },
          tr("\u8FD8\u6CA1\u6709\u4FDD\u5B58\u95E8\u6237\uFF1B\u70B9\u300C\u6DFB\u52A0\u95E8\u6237\u300D\u586B\u5199\u5730\u5740\u548C\u8D26\u53F7\u540E\u767B\u5F55\u3002")
        ),
        portalFormOpen ? h(
          "div",
          { className: "dsh-arcgis-portal-form" },
          h(
            "div",
            { className: "dsh-arcgis-card-title" },
            editingPortalId ? tr("\u7F16\u8F91\u95E8\u6237") : tr("\u6DFB\u52A0\u95E8\u6237")
          ),
          h(
            "div",
            { className: "dsh-arcgis-row" },
            h(
              "div",
              { className: "dsh-arcgis-field" },
              h("label", null, tr("\u540D\u79F0\uFF08\u53EF\u9009\uFF09")),
              h("input", {
                value: portalForm.name,
                placeholder: tr("\u4F8B\u5982 GeoScene Enterprise"),
                onChange: (e) => setPortalForm({ ...portalForm, name: e.target.value })
              })
            ),
            h(
              "div",
              { className: "dsh-arcgis-field" },
              h("label", null, tr("\u95E8\u6237\u5730\u5740")),
              h("input", {
                value: portalForm.url,
                placeholder: "https://host/portal",
                onChange: (e) => setPortalForm({ ...portalForm, url: e.target.value })
              })
            )
          ),
          h(
            "div",
            { className: "dsh-arcgis-row" },
            h(
              "div",
              { className: "dsh-arcgis-field" },
              h("label", null, tr("\u7528\u6237\u540D")),
              h("input", {
                value: portalForm.username,
                placeholder: "portaladmin",
                onChange: (e) => setPortalForm({ ...portalForm, username: e.target.value })
              })
            ),
            h(
              "div",
              { className: "dsh-arcgis-field" },
              h("label", null, tr("\u5BC6\u7801")),
              h("input", {
                type: "password",
                value: portalForm.password,
                placeholder: editingPortalId && portalForm.hasPassword ? tr("\u5DF2\u4FDD\u5B58\uFF0C\u7559\u7A7A\u8868\u793A\u4E0D\u4FEE\u6539") : tr("\u767B\u5F55\u5BC6\u7801"),
                onChange: (e) => setPortalForm({ ...portalForm, password: e.target.value })
              })
            )
          ),
          h(
            "div",
            { className: "dsh-arcgis-row" },
            h(
              "button",
              {
                type: "button",
                className: "dsh-arcgis-btn dsh-arcgis-btn-primary",
                style: { flex: "none" },
                onClick: submitPortalSignIn
              },
              tr("\u767B\u5F55\u5E76\u4FDD\u5B58")
            ),
            h(
              "button",
              {
                type: "button",
                className: "dsh-arcgis-btn",
                style: { flex: "none" },
                onClick: submitPortalSave
              },
              tr("\u4FDD\u5B58")
            ),
            h(
              "button",
              {
                type: "button",
                className: "dsh-arcgis-btn",
                style: { flex: "none" },
                onClick: closePortalForm
              },
              tr("\u53D6\u6D88")
            )
          )
        ) : null
      ),
      h(
        "div",
        { className: "dsh-arcgis-card" },
        h("div", { className: "dsh-arcgis-card-title" }, tr("\u65B0\u89C6\u56FE\u9ED8\u8BA4\u5E95\u56FE")),
        h(
          "div",
          { className: "dsh-arcgis-row" },
          h(
            "div",
            { className: "dsh-arcgis-field" },
            h("label", null, tr("\u9ED8\u8BA4\u5E95\u56FE")),
            h(
              "select",
              {
                value: viewerForm.defaultBasemap,
                onChange: (e) => setViewerForm({ ...viewerForm, defaultBasemap: e.target.value })
              },
              basemaps.map(
                (item) => h("option", { key: item.id, value: item.id }, tr(item.title || item.id))
              )
            )
          ),
          h(
            "div",
            { className: "dsh-arcgis-field" },
            h("label", null, tr("\u5929\u5730\u56FE\u6D4F\u89C8\u5668\u7AEF Token\uFF08\u7559\u7A7A\u4FDD\u6301\u5F53\u524D\uFF09")),
            h("input", {
              value: viewerForm.tiandituToken,
              placeholder: config?.viewer?.hasTiandituToken ? tr("\u5DF2\u914D\u7F6E\u81EA\u5B9A\u4E49 Token\uFF0C\u8F93\u5165\u65B0\u503C\u53EF\u66FF\u6362") : tr("\u5F53\u524D\u4F7F\u7528\u5185\u7F6E\u9ED8\u8BA4 Token\uFF0C\u53EF\u9009\u586B\u81EA\u5B9A\u4E49 Token"),
              onChange: (e) => setViewerForm({ ...viewerForm, tiandituToken: e.target.value })
            }),
            h(
              "div",
              { className: "dsh-arcgis-muted" },
              config?.viewer?.hasTiandituToken ? tr("\u5DF2\u4F7F\u7528\u81EA\u5B9A\u4E49 Token") : tr("\u4F7F\u7528\u5185\u7F6E\u9ED8\u8BA4 Token")
            )
          )
        ),
        h(
          "label",
          { className: "dsh-arcgis-check" },
          h("input", {
            type: "checkbox",
            checked: viewerForm.defaultLabels,
            onChange: (e) => setViewerForm({ ...viewerForm, defaultLabels: e.target.checked })
          }),
          h("span", null, tr("\u9ED8\u8BA4\u663E\u793A\u5929\u5730\u56FE\u6807\u6CE8"))
        ),
        h(
          "div",
          { className: "dsh-arcgis-row" },
          config?.viewer?.hasTiandituToken ? h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-btn",
              style: { flex: "none" },
              onClick: clearTiandituToken
            },
            tr("\u6062\u590D\u5185\u7F6E\u9ED8\u8BA4 Token")
          ) : null,
          h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-btn",
              style: { flex: "none" },
              onClick: saveViewer
            },
            tr("\u4FDD\u5B58\u5E95\u56FE\u8BBE\u7F6E")
          )
        )
      )
    );
  }
  function ArcGisSettingsPage() {
    return h(
      React.Fragment,
      null,
      h(ArcGisStyle),
      h(
        "div",
        { className: "dsh-arcgis-settings-page" },
        h(
          "div",
          { className: "dsh-arcgis-muted" },
          tr("\u914D\u7F6E ArcGIS Portal \u4E0E\u65B0\u89C6\u56FE\u9ED8\u8BA4\u5E95\u56FE\u3002\u4FDD\u5B58\u540E\u5DF2\u6253\u5F00\u7684\u5730\u56FE\u89C6\u56FE\u4F1A\u81EA\u52A8\u5237\u65B0 Portal \u8BA4\u8BC1\u3002")
        ),
        h(SettingsPanel, null)
      )
    );
  }
  function RenameDialog({ view, onClose, onSubmit }) {
    const [value, setValue] = React.useState(view?.title || "");
    const [busy, setBusy] = React.useState(false);
    const inputRef = React.useRef(null);
    React.useEffect(() => {
      inputRef.current?.focus?.();
      inputRef.current?.select?.();
    }, []);
    const submit = async () => {
      const title = value.trim();
      if (!title || busy) return;
      setBusy(true);
      try {
        await onSubmit(title);
        onClose();
      } finally {
        setBusy(false);
      }
    };
    return h(
      Modal,
      {
        title: tr("\u91CD\u547D\u540D\u89C6\u56FE"),
        onClose,
        footer: [
          h(
            "button",
            { key: "cancel", type: "button", className: "dsh-arcgis-btn", onClick: onClose },
            tr("\u53D6\u6D88")
          ),
          h(
            "button",
            {
              key: "save",
              type: "button",
              className: "dsh-arcgis-btn dsh-arcgis-btn-primary",
              disabled: busy || !value.trim(),
              onClick: submit
            },
            busy ? tr("\u4FDD\u5B58\u4E2D\u2026") : tr("\u4FDD\u5B58")
          )
        ]
      },
      h(
        "div",
        { className: "dsh-arcgis-field" },
        h("label", null, tr("\u89C6\u56FE\u540D\u79F0")),
        h("input", {
          ref: inputRef,
          value,
          placeholder: tr("\u8F93\u5165\u89C6\u56FE\u540D\u79F0"),
          onChange: (e) => setValue(e.target.value),
          onKeyDown: (e) => {
            if (e.key === "Enter") submit();
          }
        })
      )
    );
  }
  function Workbench({ runtime, sessionId }) {
    const [state, setState] = React.useState(null);
    const [error, setError] = React.useState("");
    const [runtimeError, setRuntimeError] = React.useState("");
    const [lastMessage, setLastMessage] = React.useState("");
    const [frameReady, setFrameReady] = React.useState(false);
    const [refreshTick, setRefreshTick] = React.useState(0);
    const [basemapOpen, setBasemapOpen] = React.useState(false);
    const [basemaps, setBasemaps] = React.useState(BASEMAP_FALLBACKS);
    const [tabMenu, setTabMenu] = React.useState(null);
    const [renameTarget, setRenameTarget] = React.useState(null);
    const [printOpen, setPrintOpen] = React.useState(false);
    const [frameReload, setFrameReload] = React.useState(0);
    const [runtimeGeneration, setRuntimeGeneration] = React.useState(0);
    const iframeRef = React.useRef(null);
    const workbenchRef = React.useRef(null);
    const frameReadyRef = React.useRef(false);
    const syncedKeyRef = React.useRef("");
    const syncedRevisionRef = React.useRef(0);
    const syncedSceneRef = React.useRef("");
    const syncedBasemapRef = React.useRef("");
    const pendingBasemapForceRef = React.useRef(false);
    const pendingHmrErrorRef = React.useRef(null);
    const activeViewIdRef = React.useRef("");
    const activeRevisionRef = React.useRef(0);
    const lastActiveViewIdRef = React.useRef("");
    const revisionErrorsRef = React.useRef([]);
    const revisionLogsRef = React.useRef([]);
    const pendingCmdsRef = React.useRef(/* @__PURE__ */ new Map());
    const processingJobsRef = React.useRef(/* @__PURE__ */ new Set());
    const stateRef = React.useRef(null);
    const processJobRef = React.useRef(null);
    const cmdTokenRef = React.useRef("");
    if (!cmdTokenRef.current) cmdTokenRef.current = makeCommandToken();
    const runtimeOriginRef = React.useRef("");
    const persistedViewStateRef = React.useRef(/* @__PURE__ */ new Map());
    const hmrAppliedRevisionRef = React.useRef(null);
    const activeViewId = state?.activeViewId || "";
    const activeView = state?.view || null;
    const activeSpatialReference = activeView?.spatialReference ?? "";
    const activeRevision = activeView?.revision || 0;
    const activeBasemapId = activeView?.basemap?.id || "none";
    const runtimeUrl = state?.runtimeUrl || "";
    let runtimeOrigin = "";
    try {
      runtimeOrigin = runtimeUrl ? new URL(runtimeUrl).origin : "";
    } catch {
      runtimeOrigin = "";
    }
    runtimeOriginRef.current = runtimeOrigin;
    stateRef.current = state;
    activeViewIdRef.current = activeViewId;
    activeRevisionRef.current = activeRevision;
    const refresh = React.useCallback(() => setRefreshTick((value) => value + 1), []);
    const call = React.useCallback(
      (path, options) => api(path, options || {}, sessionId),
      [sessionId]
    );
    const reportRuntimeStatus = React.useCallback(
      (status, message = "", revision, errors = [], logs = [], scene = null) => {
        const viewId = activeViewIdRef.current;
        if (!viewId) return;
        const rev = Number.isFinite(revision) ? revision : syncedRevisionRef.current || activeRevisionRef.current;
        call(`/views/${encodeURIComponent(viewId)}/runtime-status`, {
          method: "POST",
          body: JSON.stringify({
            state: status,
            revision: rev,
            message,
            errors: normalizeRuntimeErrors(errors),
            logs: normalizeRuntimeLogs(logs),
            ...scene && typeof scene === "object" ? { scene } : {}
          })
        }).catch(() => {
        });
      },
      [call]
    );
    const addRuntimeErrors = React.useCallback((incoming) => {
      const list = normalizeRuntimeErrors(incoming);
      const current = revisionErrorsRef.current;
      for (const entry of list) {
        if (!current.some(
          (item) => item.message === entry.message && (item.stack || "") === (entry.stack || "") && (item.title || "") === (entry.title || "")
        )) {
          current.push(entry);
        }
      }
      return list.length > 0;
    }, []);
    const sendCommand = React.useCallback((cmd, args = {}, timeoutMs = 3e4) => {
      return new Promise((resolve, reject) => {
        const win = iframeRef.current?.contentWindow;
        if (!win) {
          reject(new Error(tr("\u5730\u56FE\u8FD0\u884C\u65F6\u5C1A\u672A\u5C31\u7EEA")));
          return;
        }
        const targetOrigin = runtimeOriginRef.current;
        if (!targetOrigin) {
          reject(new Error(tr("\u5730\u56FE\u8FD0\u884C\u65F6\u5730\u5740\u65E0\u6548")));
          return;
        }
        const id = `cmd-${commandSeq += 1}`;
        const timer = setTimeout(() => {
          pendingCmdsRef.current.delete(id);
          reject(new Error(tr("\u8FD0\u884C\u65F6\u547D\u4EE4\u8D85\u65F6\uFF1A{cmd}", { cmd })));
        }, timeoutMs);
        pendingCmdsRef.current.set(id, { resolve, reject, timer });
        win.postMessage(
          {
            source: "dsh-arcgis-shell",
            type: "cmd",
            id,
            cmd,
            args,
            token: cmdTokenRef.current
          },
          targetOrigin
        );
      });
    }, []);
    const persistViewState = React.useCallback(
      async (viewId) => {
        if (!viewId || !frameReadyRef.current) return false;
        try {
          const state2 = await sendCommand("getViewState", {}, 2e3);
          if (!state2) return false;
          const next = {
            spatialReference: state2.spatialReference ?? null,
            extent: state2.extent || null,
            camera: state2.camera || null
          };
          if (!next.extent && !next.camera) return false;
          const fingerprint = JSON.stringify(next);
          if (persistedViewStateRef.current.get(viewId) === fingerprint) return true;
          await call(`/views/${encodeURIComponent(viewId)}/view`, {
            method: "POST",
            body: JSON.stringify({ state: next })
          });
          persistedViewStateRef.current.set(viewId, fingerprint);
          return true;
        } catch {
          return false;
        }
      },
      [call, sendCommand]
    );
    React.useEffect(() => {
      let alive = true;
      let timer = 0;
      const load = async () => {
        try {
          const data = await call("/state");
          if (!alive) return;
          const previousViewId = lastActiveViewIdRef.current;
          if (previousViewId && data.activeViewId && data.activeViewId !== previousViewId) {
            await persistViewState(previousViewId);
            if (!alive) return;
            lastActiveViewIdRef.current = data.activeViewId;
          } else if (data.activeViewId && !previousViewId) {
            lastActiveViewIdRef.current = data.activeViewId;
          }
          setState(data);
          setError("");
        } catch (err) {
          if (alive) setError(err?.message || String(err));
        } finally {
          if (alive) timer = setTimeout(load, document.hidden ? 3e3 : 1e3);
        }
      };
      load();
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [refreshTick, call, persistViewState]);
    React.useEffect(() => {
      const onFocus = () => refresh();
      window.addEventListener("dsh-arcgis-focus", onFocus);
      return () => window.removeEventListener("dsh-arcgis-focus", onFocus);
    }, [refresh]);
    React.useEffect(() => {
      frameReadyRef.current = false;
      setFrameReady(false);
      syncedKeyRef.current = "";
      syncedRevisionRef.current = 0;
      syncedSceneRef.current = "";
      syncedBasemapRef.current = "";
      pendingBasemapForceRef.current = false;
      pendingHmrErrorRef.current = null;
      hmrAppliedRevisionRef.current = null;
      revisionErrorsRef.current = [];
      revisionLogsRef.current = [];
      setRuntimeError("");
      for (const [, pending] of pendingCmdsRef.current) {
        clearTimeout(pending.timer);
        pending.reject(new Error(tr("\u89C6\u56FE\u5DF2\u5207\u6362")));
      }
      pendingCmdsRef.current.clear();
    }, [activeViewId, activeSpatialReference]);
    React.useEffect(() => {
      const reportRuntimeEvent = async (status, message, errors, logs, scene) => {
        const targetViewId = activeViewIdRef.current;
        if (!targetViewId) return;
        let revision = syncedRevisionRef.current || activeRevisionRef.current;
        try {
          const data = await call("/state");
          if (activeViewIdRef.current !== targetViewId) return;
          if (data?.activeViewId === targetViewId) {
            const incoming = Number(data?.view?.revision) || 0;
            if (incoming > revision) {
              hmrAppliedRevisionRef.current = { viewId: targetViewId, revision: incoming };
              revision = incoming;
            }
          }
        } catch {
        }
        reportRuntimeStatus(status, message, revision, errors, logs, scene);
      };
      const onMessage = (event) => {
        const msg = event.data;
        if (!msg || msg.source !== "dsh-arcgis-scene") return;
        if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
        if (!runtimeOriginRef.current || event.origin !== runtimeOriginRef.current) return;
        if (msg.type === "ready") {
          frameReadyRef.current = true;
          setFrameReady(true);
          syncedKeyRef.current = "";
          syncedSceneRef.current = "";
          syncedBasemapRef.current = "";
          setRuntimeGeneration((value) => value + 1);
          setRuntimeError("");
          reportRuntimeStatus("ready", "", activeRevisionRef.current, [], [], msg.scene || null);
        } else if (msg.type === "log") {
          const message = String(msg.message || "").trim().slice(0, 1e3);
          if (message && !revisionLogsRef.current.includes(message)) {
            revisionLogsRef.current.push(message);
            if (revisionLogsRef.current.length > 30) revisionLogsRef.current.shift();
          }
        } else if (msg.type === "error") {
          const message = msg.message || tr("ArcGIS \u8FD0\u884C\u65F6\u9519\u8BEF");
          if (msg.source === "vite") {
            pendingHmrErrorRef.current = {
              message,
              stack: String(msg.stack || "").slice(0, 1500),
              at: Date.now()
            };
          }
          const incoming = Array.isArray(msg.errors) && msg.errors.length ? msg.errors : [
            {
              stage: /paint\.js|样式代码/.test(message) ? "paint" : "runtime",
              message,
              stack: msg.stack || ""
            }
          ];
          addRuntimeErrors(incoming);
          setRuntimeError(message);
          reportRuntimeEvent(
            "error",
            message,
            [...revisionErrorsRef.current],
            [...revisionLogsRef.current],
            null
          );
        } else if (msg.type === "applied") {
          revisionErrorsRef.current = [];
          const logs = [...revisionLogsRef.current];
          setRuntimeError("");
          reportRuntimeEvent("applied", "", [], logs, msg.scene || null);
        } else if (msg.type === "cmd-reply") {
          const pending = pendingCmdsRef.current.get(msg.id);
          if (!pending) return;
          pendingCmdsRef.current.delete(msg.id);
          clearTimeout(pending.timer);
          if (msg.ok) pending.resolve(msg.data);
          else pending.reject(new Error(msg.error || tr("{id} \u6267\u884C\u5931\u8D25", { id: msg.id })));
        } else if (msg.type === "interact") {
          setBasemapOpen(false);
          setTabMenu(null);
        }
      };
      window.addEventListener("message", onMessage);
      return () => window.removeEventListener("message", onMessage);
    }, [reportRuntimeStatus, addRuntimeErrors, call]);
    const runQuickPrint = React.useCallback(
      async (viewId, args, fallback = false) => {
        const wanted = String(args.format || "png").toLowerCase();
        const format = ["png", "jpg", "pdf"].includes(wanted) ? wanted : "png";
        const shotFormat = format === "pdf" || format === "jpg" ? "jpg" : "png";
        const shot = await sendCommand(
          "takeScreenshot",
          { format: shotFormat, quality: 92 },
          6e4
        );
        const baseName = safeFileName(args.title || "print");
        let res;
        if (format === "pdf") {
          res = await call("/print/quick-pdf", {
            method: "POST",
            body: JSON.stringify({
              viewId,
              jpegDataUrl: shot.dataUrl,
              width: shot.width,
              height: shot.height,
              name: baseName,
              title: args.title || ""
            })
          });
        } else {
          const ext = format === "jpg" ? "jpg" : "png";
          res = await call(`/views/${encodeURIComponent(viewId)}/outputs`, {
            method: "POST",
            body: JSON.stringify({
              name: `${baseName}-${Date.now()}.${ext}`,
              dataUrl: shot.dataUrl
            })
          });
        }
        return { output: res.output, format, fallback };
      },
      [sendCommand, call]
    );
    const runPrint = React.useCallback(
      async (viewId, args = {}) => {
        if (String(args.mode || "quick").toLowerCase() === "layout") {
          throw new Error(tr("\u6392\u7248\u51FA\u56FE\u6682\u672A\u542F\u7528\uFF0C\u8BF7\u4F7F\u7528\u5FEB\u901F\u51FA\u56FE"));
        }
        const format = String(args.format || "png").toLowerCase();
        return runQuickPrint(viewId, { ...args, format }, false);
      },
      [runQuickPrint]
    );
    React.useEffect(() => {
      if (!frameReady || !activeViewId || !activeView) return;
      const key = `${activeViewId}:${activeRevision}:${runtimeGeneration}`;
      if (syncedKeyRef.current === key) return;
      syncedKeyRef.current = key;
      syncedRevisionRef.current = activeRevision;
      if (activeView.readonly) {
        revisionErrorsRef.current = [];
        revisionLogsRef.current = [];
        setRuntimeError("");
        return;
      }
      const basemapJson = JSON.stringify(activeView.basemap || null);
      const sceneKey = JSON.stringify({
        basemap: activeView.basemap || null,
        layers: activeView.layers || []
      });
      const firstSync = !syncedSceneRef.current;
      const sceneChanged = syncedSceneRef.current !== sceneKey;
      const basemapChanged = syncedBasemapRef.current !== basemapJson;
      const forceBasemap = firstSync || basemapChanged || pendingBasemapForceRef.current;
      pendingBasemapForceRef.current = false;
      syncedSceneRef.current = sceneKey;
      syncedBasemapRef.current = basemapJson;
      const hmrMark = hmrAppliedRevisionRef.current;
      if (hmrMark) {
        if (hmrMark.viewId !== activeViewId || hmrMark.revision <= activeRevision) {
          hmrAppliedRevisionRef.current = null;
        }
      }
      const hmrApplied = hmrMark && hmrMark.viewId === activeViewId && hmrMark.revision === activeRevision;
      if (hmrApplied) hmrAppliedRevisionRef.current = null;
      if (hmrApplied && !sceneChanged && !forceBasemap) {
        pendingHmrErrorRef.current = null;
        revisionErrorsRef.current = [];
        revisionLogsRef.current = [];
        return;
      }
      const pendingHmr = pendingHmrErrorRef.current;
      if (pendingHmr && Date.now() - pendingHmr.at < 15e3) {
        pendingHmrErrorRef.current = null;
      }
      revisionErrorsRef.current = [];
      revisionLogsRef.current = [];
      if (pendingHmr && Date.now() - pendingHmr.at < 15e3) {
        addRuntimeErrors([
          { stage: "paint", message: pendingHmr.message, stack: pendingHmr.stack || "" }
        ]);
      }
      setRuntimeError("");
      (async () => {
        try {
          if (sceneChanged || forceBasemap) {
            const syncResult = await sendCommand(
              "syncView",
              { view: activeView, forceBasemap },
              6e4
            );
            const layerErrors = normalizeRuntimeErrors(
              (syncResult?.errors || []).map((item) => ({
                key: item.key,
                title: item.title,
                stage: item.stage || "layer",
                message: item.error || item.message || String(item)
              }))
            );
            if (layerErrors.length) addRuntimeErrors(layerErrors);
          } else {
            await sendCommand("reapply", {}, 3e4);
          }
          if (syncedKeyRef.current === key && revisionErrorsRef.current.length) {
            const errors = [...revisionErrorsRef.current];
            const logs = [...revisionLogsRef.current];
            const message = formatRuntimeErrors(errors);
            setRuntimeError(errors[0]?.message || message);
            reportRuntimeStatus("error", message, activeRevision, errors, logs);
          }
        } catch (err) {
          const message = err?.message || String(err);
          const stale = syncedKeyRef.current !== key || /视图已切换|视图已选择|视图已删除|View switched|View selected|View deleted/.test(message);
          if (!stale) {
            syncedKeyRef.current = "";
            addRuntimeErrors([{ stage: "runtime", message, stack: err?.stack || "" }]);
            const errors = [...revisionErrorsRef.current];
            const logs = [...revisionLogsRef.current];
            setRuntimeError(message);
            reportRuntimeStatus("error", message, activeRevision, errors, logs);
          }
        }
      })();
    }, [
      frameReady,
      activeViewId,
      activeRevision,
      activeView,
      runtimeGeneration,
      sendCommand,
      reportRuntimeStatus,
      addRuntimeErrors
    ]);
    React.useEffect(() => {
      if (!frameReady || !activeViewId) return void 0;
      const timer = setInterval(() => {
        if (!document.hidden) persistViewState(activeViewId).catch(() => {
        });
      }, 8e3);
      const onVisibility = () => {
        if (document.visibilityState === "hidden") {
          persistViewState(activeViewId).catch(() => {
          });
        }
      };
      document.addEventListener("visibilitychange", onVisibility);
      return () => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }, [frameReady, activeViewId, activeSpatialReference, persistViewState]);
    React.useEffect(() => {
      const onConfigChanged = () => {
        refresh();
        if (frameReadyRef.current) {
          sendCommand("reloadPortalAuth", {}, 15e3).catch(() => {
          });
        }
      };
      window.addEventListener("dsh-arcgis-config-changed", onConfigChanged);
      return () => window.removeEventListener("dsh-arcgis-config-changed", onConfigChanged);
    }, [refresh, sendCommand]);
    const waitForRuntimeReady = React.useCallback(async (timeoutMs = 3e4) => {
      if (frameReadyRef.current) return;
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (frameReadyRef.current) return;
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      throw new Error(
        tr("\u5730\u56FE\u8FD0\u884C\u65F6\u5728 {seconds} \u79D2\u5185\u672A\u5C31\u7EEA\uFF0C\u8BF7\u786E\u8BA4 ArcGIS \u9762\u677F\u5DF2\u6253\u5F00\u540E\u91CD\u8BD5", {
          seconds: Math.round(timeoutMs / 1e3)
        })
      );
    }, []);
    processJobRef.current = async (job) => {
      try {
        const current = stateRef.current;
        const args = job.args || {};
        const targetViewId = args.viewId || current?.activeViewId;
        if (!targetViewId) throw new Error(tr("\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u89C6\u56FE"));
        if (current?.activeViewId !== targetViewId) {
          await call(`/views/${encodeURIComponent(targetViewId)}/activate`, { method: "POST" });
          refresh();
          return;
        }
        try {
          openArcgisPanel(runtime, sessionId);
        } catch {
        }
        await waitForRuntimeReady(3e4);
        if (job.type === "print") {
          const res = await runPrint(targetViewId, args);
          await call(`/jobs/${encodeURIComponent(job.id)}/result`, {
            method: "POST",
            body: JSON.stringify({ ok: true, result: res })
          });
          setLastMessage(
            tr("\u51FA\u56FE\u5B8C\u6210\uFF1A{name}{fallback}", {
              name: res.output?.name || "",
              fallback: res.fallback ? tr("\uFF08\u5DF2\u56DE\u9000\u622A\u56FE\uFF09") : ""
            })
          );
          refresh();
          return;
        }
        throw new Error(tr("\u4E0D\u652F\u6301\u7684\u4EFB\u52A1\u7C7B\u578B\uFF1A{type}", { type: job.type }));
      } catch (err) {
        try {
          await call(`/jobs/${encodeURIComponent(job.id)}/result`, {
            method: "POST",
            body: JSON.stringify({ ok: false, error: err?.message || String(err) })
          });
        } catch {
        }
        setLastMessage(tr("\u4EFB\u52A1\u5931\u8D25\uFF1A{error}", { error: err?.message || err }));
      } finally {
        processingJobsRef.current.delete(job.id);
      }
    };
    React.useEffect(() => {
      let alive = true;
      let timer = 0;
      const tick = async () => {
        if (alive) {
          try {
            const res = await call("/jobs/pending");
            for (const job of res.jobs || []) {
              if (processingJobsRef.current.has(job.id)) continue;
              processingJobsRef.current.add(job.id);
              Promise.resolve(processJobRef.current?.(job)).catch(() => {
                processingJobsRef.current.delete(job.id);
              });
            }
          } catch {
          }
        }
        if (alive) timer = setTimeout(tick, document.hidden ? 3e3 : 900);
      };
      timer = setTimeout(tick, 500);
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [call]);
    const activeBasemapInfo = React.useMemo(() => {
      if (!activeView) return tr("\u65E0\u5E95\u56FE");
      if (activeView.readonly) return tr("Portal \u5E95\u56FE\uFF08\u53EA\u8BFB\uFF09");
      const def = activeView.basemap;
      if (!def || def.id === "none") return tr("\u65E0\u5E95\u56FE");
      return tr(def.title || def.id || "\u5E95\u56FE");
    }, [activeView]);
    const activeBasemapDef = activeView?.basemap || null;
    const basemapLabels = activeBasemapDef?.labels !== false;
    const basemapLabelsTogglable = Boolean(
      activeBasemapDef && activeBasemapDef.id !== "none" && (activeBasemapDef.kind === "tianditu" || String(activeBasemapDef.id || "").startsWith("tianditu-") || activeBasemapDef.kind === "portal" && activeBasemapDef.labelsSupported === true)
    );
    const activateView = async (viewId) => {
      try {
        await persistViewState(activeViewId);
        await call(`/views/${encodeURIComponent(viewId)}/activate`, { method: "POST" });
        lastActiveViewIdRef.current = viewId;
        refresh();
      } catch (err) {
        setError(err?.message || String(err));
      }
    };
    const deleteView = async (viewId) => {
      const views = state?.views || [];
      if (views.length <= 1) return;
      const target = views.find((item) => item.id === viewId);
      try {
        if (typeof window.confirm === "function" && !window.confirm(tr("\u5220\u9664\u89C6\u56FE\u300C{title}\u300D\uFF1F", { title: target?.title || viewId }))) {
          return;
        }
        await call(`/views/${encodeURIComponent(viewId)}`, { method: "DELETE" });
        persistedViewStateRef.current.delete(viewId);
        setTabMenu(null);
        refresh();
      } catch (err) {
        setError(err?.message || String(err));
      }
    };
    const renameView = async (viewId, title) => {
      try {
        await call(`/views/${encodeURIComponent(viewId)}`, {
          method: "PATCH",
          body: JSON.stringify({ title })
        });
        refresh();
      } catch (err) {
        setError(err?.message || String(err));
        throw err;
      }
    };
    const chooseBasemap = async (option) => {
      setBasemapOpen(false);
      if (!activeViewId) return;
      try {
        const res = await call(`/views/${encodeURIComponent(activeViewId)}/basemap`, {
          method: "POST",
          body: JSON.stringify({ id: option.id, labels: basemapLabels })
        });
        pendingBasemapForceRef.current = true;
        refresh();
        setLastMessage(
          res?.rebuilt ? tr("\u5DF2\u5207\u6362\u5E95\u56FE\uFF1A{title}\uFF0C\u89C6\u56FE\u5750\u6807\u7CFB\u5DF2\u8C03\u6574\u4E3A EPSG:{sr}", {
            title: tr(option.title || option.id),
            sr: res.spatialReference
          }) : tr("\u5DF2\u5207\u6362\u5E95\u56FE\uFF1A{title}", { title: tr(option.title || option.id) })
        );
      } catch (err) {
        setError(err?.message || String(err));
      }
    };
    const setBasemapLabels = async (visible) => {
      if (!activeViewId || !activeBasemapDef || activeBasemapDef.id === "none") return;
      try {
        await call(`/views/${encodeURIComponent(activeViewId)}/basemap`, {
          method: "POST",
          body: JSON.stringify({ basemap: { ...activeBasemapDef, labels: Boolean(visible) } })
        });
        pendingBasemapForceRef.current = true;
        refresh();
        setLastMessage(visible ? tr("\u5DF2\u663E\u793A\u5E95\u56FE\u6807\u6CE8") : tr("\u5DF2\u9690\u85CF\u5E95\u56FE\u6807\u6CE8"));
      } catch (err) {
        setError(err?.message || String(err));
      }
    };
    const openBasemapMenu = async () => {
      if (activeView?.readonly) return;
      const next = !basemapOpen;
      setBasemapOpen(next);
      if (!next) return;
      try {
        const res = await call("/basemaps");
        if (res.basemaps?.length) setBasemaps(res.basemaps);
      } catch {
      }
    };
    const openPrintDialog = () => {
      setPrintOpen(true);
    };
    React.useEffect(() => {
      const onLoginNotice = (event) => {
        const message = event?.detail?.message;
        if (message) setLastMessage(String(message));
      };
      window.addEventListener("dsh-arcgis-login-required", onLoginNotice);
      return () => window.removeEventListener("dsh-arcgis-login-required", onLoginNotice);
    }, []);
    React.useEffect(() => {
      if (!basemapOpen) return void 0;
      const onPointerDown = (event) => {
        const wrap = workbenchRef.current?.querySelector?.(".dsh-arcgis-menu-wrap");
        if (wrap && event.target instanceof Node && wrap.contains(event.target)) return;
        setBasemapOpen(false);
      };
      const onKeyDown = (event) => {
        if (event.key === "Escape") setBasemapOpen(false);
      };
      document.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("keydown", onKeyDown);
      return () => {
        document.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("keydown", onKeyDown);
      };
    }, [basemapOpen]);
    React.useEffect(() => {
      setBasemapOpen(false);
      setTabMenu(null);
    }, [activeViewId, sessionId]);
    React.useEffect(() => {
      if (!lastMessage) return void 0;
      const timer = setTimeout(() => setLastMessage(""), 5e3);
      return () => clearTimeout(timer);
    }, [lastMessage]);
    const reloadRuntime = () => {
      frameReadyRef.current = false;
      setFrameReady(false);
      syncedKeyRef.current = "";
      syncedSceneRef.current = "";
      syncedBasemapRef.current = "";
      pendingBasemapForceRef.current = false;
      pendingHmrErrorRef.current = null;
      revisionErrorsRef.current = [];
      revisionLogsRef.current = [];
      setRuntimeError("");
      setLastMessage("");
      setFrameReload((value) => value + 1);
    };
    const refreshView = async (viewId) => {
      setTabMenu(null);
      try {
        if (viewId !== activeViewId) {
          await persistViewState(activeViewId);
          await call(`/views/${encodeURIComponent(viewId)}/activate`, { method: "POST" });
          lastActiveViewIdRef.current = viewId;
          refresh();
        } else {
          await persistViewState(activeViewId);
          reloadRuntime();
        }
        setLastMessage(tr("\u5DF2\u5237\u65B0\u89C6\u56FE"));
      } catch (err) {
        setError(err?.message || String(err));
      }
    };
    const bannerError = error || runtimeError;
    const bannerText = error ? tr("\u63A5\u53E3\u9519\u8BEF\uFF1A{error}", { error }) : runtimeError ? runtimeError : lastMessage;
    return h(
      "div",
      { ref: workbenchRef, className: "dsh-arcgis-workbench" },
      h(ArcGisStyle),
      h(
        "div",
        { className: "dsh-arcgis-viewbar" },
        h(
          "div",
          { className: "dsh-arcgis-view-tabs", role: "tablist", "aria-label": tr("\u89C6\u56FE\u5217\u8868") },
          (state?.views || []).map((view) => {
            const active = view.id === activeViewId;
            const is3d = view.viewType === "global-scene" || view.viewType === "local-scene";
            const onlyOne = (state?.views?.length || 0) <= 1;
            return h(
              "div",
              {
                key: view.id,
                role: "tab",
                tabIndex: 0,
                className: "dsh-arcgis-view-tab",
                "data-active": String(active),
                title: tr("{title}\n\u53F3\u952E\u53EF\u6253\u5370 / \u91CD\u547D\u540D / \u5220\u9664", {
                  title: view.title || tr("\u672A\u547D\u540D\u89C6\u56FE")
                }),
                onClick: () => {
                  if (!active) activateView(view.id);
                },
                onDoubleClick: () => setRenameTarget(view),
                onContextMenu: (e) => {
                  e.preventDefault();
                  const rect = workbenchRef.current?.getBoundingClientRect?.();
                  setTabMenu({
                    viewId: view.id,
                    x: Math.max(4, e.clientX - (rect?.left || 0)),
                    y: Math.max(4, e.clientY - (rect?.top || 0))
                  });
                },
                onKeyDown: (e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    if (!active) activateView(view.id);
                  }
                }
              },
              h("span", { className: "dsh-arcgis-view-tab-name" }, view.title || tr("\u672A\u547D\u540D\u89C6\u56FE")),
              view.readonly ? h(
                "span",
                { className: "dsh-arcgis-view-tab-kind", title: tr("\u53EA\u8BFB Portal Web Map / Web Scene") },
                tr("\u53EA\u8BFB")
              ) : null,
              is3d ? h(
                "span",
                { className: "dsh-arcgis-view-tab-kind" },
                view.viewType === "local-scene" ? tr("\u5C40\u90E8") : "3D"
              ) : null,
              h(
                "button",
                {
                  type: "button",
                  className: "dsh-arcgis-view-tab-close",
                  disabled: onlyOne,
                  title: onlyOne ? tr("\u81F3\u5C11\u4FDD\u7559\u4E00\u4E2A\u89C6\u56FE") : tr("\u5220\u9664\u89C6\u56FE"),
                  "aria-label": tr("\u5173\u95ED\u89C6\u56FE {title}", { title: view.title || view.id }),
                  onClick: (e) => {
                    e.stopPropagation();
                    deleteView(view.id);
                  }
                },
                "\xD7"
              )
            );
          })
        ),
        h(
          "div",
          { className: "dsh-arcgis-viewbar-actions" },
          h(
            "div",
            { className: "dsh-arcgis-menu-wrap" },
            h(
              "button",
              {
                type: "button",
                className: "dsh-arcgis-btn dsh-arcgis-btn-ghost",
                title: activeView?.readonly ? tr("\u53EA\u8BFB Portal \u89C6\u56FE\u4E0D\u80FD\u4FEE\u6539\u5E95\u56FE") : tr("\u5E95\u56FE\uFF1A{basemap}", { basemap: activeBasemapInfo }),
                onClick: openBasemapMenu,
                disabled: !activeViewId || Boolean(activeView?.readonly)
              },
              tr("\u5E95\u56FE")
            ),
            basemapOpen ? h(
              "div",
              { className: "dsh-arcgis-menu", role: "menu" },
              h(
                "div",
                { className: "dsh-arcgis-menu-head" },
                h("span", null, tr("\u5E95\u56FE")),
                h(
                  "label",
                  { className: "dsh-arcgis-check dsh-arcgis-menu-check" },
                  h("input", {
                    type: "checkbox",
                    checked: basemapLabels,
                    disabled: !basemapLabelsTogglable,
                    onChange: (e) => setBasemapLabels(e.target.checked)
                  }),
                  h("span", null, tr("\u663E\u793A\u6807\u6CE8"))
                )
              ),
              activeBasemapDef?.kind === "portal" ? h(
                "div",
                { className: "dsh-arcgis-muted dsh-arcgis-menu-note" },
                tr("\u5F53\u524D\u4F7F\u7528 Portal \u5E95\u56FE\uFF1A{title}", {
                  title: tr(activeBasemapDef.title || "\u672A\u547D\u540D\u5E95\u56FE")
                })
              ) : null,
              basemaps.map(
                (item) => h(
                  "button",
                  {
                    key: item.id,
                    type: "button",
                    className: "dsh-arcgis-menu-item",
                    "data-active": String(item.id === activeBasemapId),
                    onClick: () => chooseBasemap(item)
                  },
                  h("span", null, tr(item.title || item.id)),
                  item.id === activeBasemapId ? h("span", null, "\u2713") : null
                )
              )
            ) : null
          )
        )
      ),
      h(
        "div",
        { className: "dsh-arcgis-body" },
        h(
          "div",
          { className: "dsh-arcgis-map-wrap" },
          activeViewId && runtimeUrl ? h("iframe", {
            key: `${sessionId || ""}:${activeViewId}:${activeSpatialReference}:${frameReload}:${runtimeUrl}:${activeView?.readonly ? activeView?.portalItem?.savedAt || activeView?.portalItem?.itemModified || "" : ""}`,
            ref: iframeRef,
            className: "dsh-arcgis-map-frame",
            title: tr("ArcGIS \u5730\u56FE"),
            src: `${runtimeUrl}?mode=${encodeURIComponent(
              activeView?.viewType === "global-scene" ? "global" : activeView?.viewType === "local-scene" ? "local" : "map"
            )}${activeView?.spatialReference ? `&sr=${encodeURIComponent(activeView.spatialReference)}` : ""}${activeViewId ? `&viewId=${encodeURIComponent(activeViewId)}` : ""}${sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : ""}&parentOrigin=${encodeURIComponent(window.location.origin)}&cmdToken=${encodeURIComponent(cmdTokenRef.current)}`
          }) : h(
            "div",
            { className: "dsh-arcgis-map-placeholder" },
            activeViewId ? state?.runtimeError ? tr("Vite \u8FD0\u884C\u65F6\u542F\u52A8\u5931\u8D25\uFF1A{error}", { error: state.runtimeError }) : tr("\u6B63\u5728\u542F\u52A8\u672C\u5730 Vite \u8FD0\u884C\u65F6\u2026") : tr("\u6B63\u5728\u51C6\u5907\u89C6\u56FE\u2026")
          ),
          h(
            "div",
            {
              className: "dsh-arcgis-banner",
              "data-kind": bannerError ? "error" : "info",
              hidden: !bannerText
            },
            h("span", null, bannerText),
            runtimeError ? h(
              "button",
              { type: "button", className: "dsh-arcgis-btn", onClick: reloadRuntime },
              tr("\u91CD\u65B0\u52A0\u8F7D")
            ) : null,
            h(
              "button",
              {
                type: "button",
                className: "dsh-arcgis-btn",
                onClick: () => {
                  setError("");
                  setRuntimeError("");
                  setLastMessage("");
                }
              },
              tr("\u5173\u95ED")
            )
          )
        )
      ),
      printOpen ? h(PrintDialog, {
        view: activeView,
        sessionId,
        onClose: () => setPrintOpen(false),
        onSubmit: async (args) => {
          const res = await runPrint(activeViewId, args);
          refresh();
          return res;
        }
      }) : null,
      tabMenu ? [
        h("div", {
          key: "backdrop",
          className: "dsh-arcgis-context-backdrop",
          onClick: () => setTabMenu(null)
        }),
        h(
          "div",
          {
            key: "menu",
            className: "dsh-arcgis-menu dsh-arcgis-context-menu",
            role: "menu",
            style: { left: tabMenu.x, top: tabMenu.y }
          },
          h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-menu-item",
              onClick: () => {
                const targetId = tabMenu.viewId;
                refreshView(targetId);
              }
            },
            tr("\u5237\u65B0\u89C6\u56FE")
          ),
          h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-menu-item",
              onClick: async () => {
                const targetId = tabMenu.viewId;
                setTabMenu(null);
                if (targetId !== activeViewId) await activateView(targetId);
                openPrintDialog();
              }
            },
            tr("\u6253\u5370\u51FA\u56FE")
          ),
          h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-menu-item",
              onClick: () => {
                const target = (state?.views || []).find((item) => item.id === tabMenu.viewId);
                setTabMenu(null);
                if (target) setRenameTarget(target);
              }
            },
            tr("\u91CD\u547D\u540D\u89C6\u56FE")
          ),
          h(
            "button",
            {
              type: "button",
              className: "dsh-arcgis-menu-item dsh-arcgis-menu-item-danger",
              disabled: (state?.views?.length || 0) <= 1,
              onClick: () => {
                const targetId = tabMenu.viewId;
                setTabMenu(null);
                deleteView(targetId);
              }
            },
            tr("\u5220\u9664\u89C6\u56FE")
          )
        )
      ] : null,
      renameTarget ? h(RenameDialog, {
        view: renameTarget,
        onClose: () => setRenameTarget(null),
        onSubmit: (title) => renameView(renameTarget.id, title)
      }) : null
    );
  }
  function makeLauncher(runtime, t) {
    return function DshArcgisLauncher(props) {
      const sessionId = props?.sessionId;
      React.useEffect(() => {
        let alive = true;
        let timer = 0;
        api("/prewarm", { method: "POST" }, sessionId).catch(() => {
        });
        const tick = async () => {
          if (alive) {
            try {
              const pending = await api("/pending", {}, sessionId).catch(() => null);
              const focusRes = pending?.focus || null;
              const jobsRes = pending?.jobs?.length ? pending : null;
              if (focusRes?.pending) {
                openArcgisPanel(runtime, sessionId);
                try {
                  window.dispatchEvent(
                    new CustomEvent("dsh-arcgis-focus", { detail: focusRes })
                  );
                } catch {
                }
                if (focusRes.action === "settings") {
                  requestOpenArcgisSettings();
                  try {
                    window.dispatchEvent(
                      new CustomEvent("dsh-arcgis-login-required", { detail: focusRes })
                    );
                  } catch {
                  }
                }
              }
              if ((jobsRes?.jobs || []).length) {
                openArcgisPanel(runtime, sessionId);
              }
            } catch {
            }
          }
          if (alive) timer = setTimeout(tick, document.hidden ? 3e3 : 600);
        };
        timer = setTimeout(tick, 300);
        return () => {
          alive = false;
          clearTimeout(timer);
        };
      }, [sessionId]);
      return h(
        React.Fragment,
        null,
        h(ArcGisStyle),
        h(
          "button",
          {
            type: "button",
            className: "dsh-arcgis-launcher",
            title: t("enter"),
            "aria-label": t("enter"),
            onClick: () => openArcgisPanel(runtime, sessionId)
          },
          h(MapIcon, { size: 13 }),
          h("span", null, t("launcher"))
        )
      );
    };
  }
  function makeTab(runtime) {
    return function DshArcgisTabEntry(props) {
      const sessionId = props?.sessionId || "";
      return h(
        "div",
        { className: "dsh-arcgis-tab-root" },
        h(
          OverlayBoundary,
          { key: sessionId || "default" },
          h(Workbench, { key: sessionId || "default", runtime, sessionId })
        )
      );
    };
  }
  function makeSettingsPage() {
    return function DshArcgisSettingsEntry() {
      return h(ArcGisSettingsPage, null);
    };
  }
  function createPlugin(ReactRuntime) {
    React = ReactRuntime;
    h = React.createElement;
    OverlayBoundary = class OverlayBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { failed: false, attempt: 0 };
        this.retry = this.retry.bind(this);
      }
      static getDerivedStateFromError() {
        return { failed: true };
      }
      componentDidCatch(error) {
        console.error("[dsh-arcgis-services-viewer] workbench render failed", error);
      }
      retry() {
        this.setState((state) => ({ failed: false, attempt: state.attempt + 1 }));
      }
      render() {
        if (!this.state.failed) {
          return h(
            "div",
            { className: "dsh-arcgis-overlay-body", "data-attempt": this.state.attempt },
            this.props.children
          );
        }
        return h(
          "div",
          { className: "dsh-arcgis-fallback", role: "alert" },
          h(
            "div",
            { className: "dsh-arcgis-fallback-card" },
            h("div", { className: "dsh-arcgis-brand-title" }, tr("ArcGIS \u89C6\u56FE\u754C\u9762\u5F02\u5E38")),
            h(
              "div",
              { className: "dsh-arcgis-empty" },
              tr("\u5730\u56FE\u670D\u52A1\u4ECD\u5728\u8FD0\u884C\uFF0C\u53EF\u4EE5\u91CD\u65B0\u6E32\u67D3\u8FD9\u4E2A\u9762\u677F\u3002")
            ),
            h(
              "div",
              { className: "dsh-arcgis-fallback-actions" },
              h(
                "button",
                { type: "button", className: "dsh-arcgis-btn", onClick: this.retry },
                tr("\u91CD\u65B0\u6E32\u67D3")
              ),
              this.props.onExit ? h(
                "button",
                {
                  type: "button",
                  className: "dsh-arcgis-btn dsh-arcgis-btn-primary",
                  onClick: this.props.onExit
                },
                tr("\u9000\u51FA\u5DE5\u4F5C\u53F0")
              ) : null
            )
          )
        );
      }
    };
    function apply(ctx) {
      const t = typeof ctx.locale?.bind === "function" ? ctx.locale.bind(NS) : (key) => zh2[key] || key;
      translateText = (text) => {
        try {
          const value = t(text);
          return typeof value === "string" && value ? value : text;
        } catch {
          return text;
        }
      };
      if (ctx.locale?.register) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh: zh2, en: en2 }),
          "dsh-arcgis-services-viewer: dictionaries"
        );
      }
      tabTitleText = t("tab");
      ensureArcgisTabType(ctx);
      ctx.slots.inject(
        "sidebar.right.pane.tab",
        () => ctx.slots.register(
          {
            name: "sidebar.right.pane.tab",
            key: TAB_ID,
            ...ctx.locale ? { locale: NS } : {}
          },
          makeTab(ctx)
        )
      );
      ctx.slots.inject(
        "conversation.session.header.utilities",
        () => ctx.slots.register(
          {
            name: "conversation.session.header.utilities",
            id: "dsh-arcgis-services-viewer-launcher",
            order: 45,
            ...ctx.locale ? { locale: NS } : {}
          },
          makeLauncher(ctx, t)
        )
      );
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          {
            name: "settings.section",
            id: "dsh-arcgis-services-viewer",
            order: 80,
            label: () => t("settingsTitle"),
            ...ctx.locale ? { locale: NS } : {}
          },
          makeSettingsPage()
        )
      );
    }
    return {
      inject: ["slots", "locale", "sidebarRight"],
      apply
    };
  }

  // src/client.entry.js
  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    factory(require2) {
      const React2 = require2("react");
      return createPlugin(React2);
    }
  });
})();
