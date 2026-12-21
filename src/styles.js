export const BASE_CSS = `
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
