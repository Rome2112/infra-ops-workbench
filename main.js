import {
  CATEGORIES, STATES, STATE_LABELS, loadState, createService, updateService,
  deleteService, resetState, importState, exportState,
} from './store.js';

const CATEGORY_GLYPHS = { network: '⌁', identity: '◇', compute: '▦', storage: '▤', messaging: '⇄' };
const CATEGORY_LABELS = { network: 'Network', identity: 'Identity', compute: 'Compute', storage: 'Storage', messaging: 'Messaging' };
const $ = (selector) => document.querySelector(selector);
const elements = {
  list: $('#service-list'), timeline: $('#timeline-list'), kpis: $('#kpi-grid'),
  count: $('#service-count'), incidentCount: $('#incident-count'), search: $('#search-input'),
  category: $('#category-filter'), status: $('#status-filter'), clear: $('#clear-filters'),
  footer: $('#service-footer-text'), dialog: $('#service-dialog'), form: $('#service-form'),
  id: $('#service-id'), name: $('#service-name'), slug: $('#service-slug'),
  categoryField: $('#service-category'), state: $('#service-status'), description: $('#service-description'),
  rootCause: $('#root-cause'), rootCauseWrap: $('#root-cause-wrap'), notice: $('#status-notice'),
  title: $('#dialog-title'), copy: $('#dialog-copy'), save: $('#save-service'), remove: $('#delete-service'),
  formError: $('#form-error'), toast: $('#toast'), confirm: $('#confirm-dialog'),
  confirmTitle: $('#confirm-title'), confirmCopy: $('#confirm-copy'), confirmAccept: $('#confirm-accept'),
  importFile: $('#import-file'),
};
let state = loadState();
let toastTimer;
let slugEdited = false;
let showAllIncidents = false;
let pendingConfirmation = null;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function makeSlug(value) {
  return value.toLowerCase().trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
}
function relativeTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function fullTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function timeSince(value) {
  if (!value) return 'No changes yet';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
function currentServices() { return state.services; }
function matchingServices() {
  const query = elements.search.value.trim().toLowerCase();
  return currentServices().filter((service) => {
    const matchesText = !query || [service.name, service.slug, service.description, service.category].some((value) => String(value || '').toLowerCase().includes(query));
    return matchesText && (!elements.category.value || service.category === elements.category.value)
      && (!elements.status.value || service.state === elements.status.value);
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function renderKpis() {
  const services = currentServices();
  const operational = services.filter((service) => service.state === 'operational').length;
  const percent = services.length ? Math.round((operational / services.length) * 100) : 0;
  const active = services.filter((service) => service.state === 'degraded' || service.state === 'outage').length;
  const latest = [...state.incidents].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];
  const values = [
    { label: 'TOTAL SERVICES', value: services.length, symbol: '▦', foot: `${services.length} tracked in inventory`, color: 'blue' },
    { label: 'OPERATIONAL', value: `${percent}<span class="unit">%</span>`, symbol: '✓', foot: `${operational} of ${services.length} services healthy`, color: 'green' },
    { label: 'ACTIVE INCIDENTS', value: active, symbol: '⚠', foot: active ? 'Degraded or outage state' : 'No service-impacting incidents', color: active ? 'orange' : 'green' },
    { label: 'LAST STATE CHANGE', value: latest ? esc(timeSince(latest.timestamp)) : '—', symbol: '◷', foot: latest ? `${state.incidents.length} events in history` : 'No changes recorded', color: 'purple' },
  ];
  elements.kpis.innerHTML = values.map((metric) => `<article class="kpi-card ${metric.color}"><div class="kpi-top"><span class="kpi-label">${metric.label}</span><span class="kpi-symbol" aria-hidden="true">${metric.symbol}</span></div><div class="kpi-value">${metric.value}</div><div class="kpi-foot">${metric.foot}</div></article>`).join('');
}

function renderServices() {
  const services = matchingServices();
  const filtersActive = Boolean(elements.search.value.trim() || elements.category.value || elements.status.value);
  elements.count.textContent = String(state.services.length);
  elements.footer.textContent = `${services.length ? 1 : 0}–${services.length} of ${state.services.length} services`;
  elements.clear.hidden = !filtersActive;
  if (!services.length) {
    elements.list.innerHTML = `<div class="list-empty"><strong>${state.services.length ? 'No matching services' : 'Your inventory is empty'}</strong><p>${state.services.length ? 'Try another search or clear the current filters.' : 'Add a service to start tracking infrastructure health.'}</p>${filtersActive ? '<button class="button button-quiet" data-action="clear">Clear filters</button>' : ''}</div>`;
    return;
  }
  elements.list.innerHTML = services.map((service) => `
    <article class="service-row" data-service-row="${esc(service.id)}">
      <div class="service-identity"><span class="service-glyph" aria-hidden="true">${CATEGORY_GLYPHS[service.category] || '◈'}</span><span class="service-main"><strong class="service-name">${esc(service.name)}</strong><small class="service-slug">${esc(service.slug)}</small></span></div>
      <span class="category-text"><i class="category-dot"></i>${esc(CATEGORY_LABELS[service.category] || service.category)}</span>
      <span class="service-state state-${esc(service.state)}">${esc(STATE_LABELS[service.state])}</span>
      <time class="service-updated" datetime="${esc(service.updatedAt)}" title="${esc(fullTime(service.updatedAt))}">${esc(relativeTime(service.updatedAt))}</time>
      <span class="row-actions"><button class="row-menu-button" type="button" data-action="menu" data-id="${esc(service.id)}" aria-label="Actions for ${esc(service.name)}" aria-expanded="false">···</button></span>
    </article>`).join('');
}

function renderTimeline() {
  const events = [...state.incidents].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  elements.incidentCount.textContent = String(events.length);
  const shown = showAllIncidents ? events : events.slice(0, 7);
  $('#show-all-incidents').hidden = events.length <= 7;
  $('#show-all-incidents').textContent = showAllIncidents ? 'Show recent' : 'Show all';
  if (!shown.length) {
    elements.timeline.innerHTML = '<div class="timeline-empty">No events yet. Service state changes will appear here.</div>';
    return;
  }
  elements.timeline.innerHTML = shown.map((event) => `<article class="timeline-event"><div class="timeline-rail"><span class="event-marker state-${esc(event.newState)}" aria-hidden="true">${event.newState === 'outage' ? '!' : event.newState === 'operational' ? '✓' : '↗'}</span></div><div class="event-content"><div class="event-topline"><strong class="event-service">${esc(event.serviceName)}</strong><time class="event-time" datetime="${esc(event.timestamp)}" title="${esc(fullTime(event.timestamp))}">${esc(relativeTime(event.timestamp))}</time></div><div class="event-transition"><span class="event-state ${esc(event.previousState)}">${esc(STATE_LABELS[event.previousState])}</span><span class="event-arrow">→</span><span class="event-state ${esc(event.newState)}">${esc(STATE_LABELS[event.newState])}</span></div><p class="event-note">${esc(event.rootCause)}</p></div></article>`).join('');
}
function render() { renderKpis(); renderServices(); renderTimeline(); }

function showToast(message, isError = false) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle('error', isError);
  elements.toast.classList.add('show');
  toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 3200);
}
function resetErrors() {
  $('#name-error').textContent = '';
  $('#slug-error').textContent = '';
  elements.formError.textContent = '';
  elements.name.removeAttribute('aria-invalid');
  elements.slug.removeAttribute('aria-invalid');
}
function openForm(service = null) {
  resetErrors();
  elements.form.reset();
  elements.id.value = service?.id || '';
  elements.name.value = service?.name || '';
  elements.slug.value = service?.slug || '';
  elements.categoryField.value = service?.category || 'network';
  elements.state.value = service?.state || 'operational';
  elements.description.value = service?.description || '';
  elements.rootCause.value = '';
  elements.title.textContent = service ? 'Edit service' : 'Add service';
  elements.copy.textContent = service ? 'Update service details and current operational state.' : 'Register a service in your infrastructure inventory.';
  elements.save.textContent = service ? 'Save changes' : 'Add service';
  elements.remove.hidden = !service;
  elements.notice.hidden = !service;
  elements.rootCauseWrap.hidden = !service;
  slugEdited = Boolean(service);
  elements.dialog.showModal();
  window.setTimeout(() => elements.name.focus(), 0);
}
function validateForm() {
  resetErrors();
  const name = elements.name.value.trim();
  const slug = elements.slug.value.trim().toLowerCase();
  let valid = true;
  if (!name) {
    $('#name-error').textContent = 'Enter a service name.';
    elements.name.setAttribute('aria-invalid', 'true');
    valid = false;
  }
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    $('#slug-error').textContent = 'Use lowercase letters, numbers, and single hyphens.';
    elements.slug.setAttribute('aria-invalid', 'true');
    valid = false;
  } else if (state.services.some((service) => service.slug === slug && service.id !== elements.id.value)) {
    $('#slug-error').textContent = 'This identifier is already in use.';
    elements.slug.setAttribute('aria-invalid', 'true');
    valid = false;
  }
  if (!CATEGORIES.includes(elements.categoryField.value) || !STATES.includes(elements.state.value)) valid = false;
  return valid;
}
function handleSave(event) {
  event.preventDefault();
  if (!validateForm()) return;
  const values = {
    name: elements.name.value.trim(), slug: elements.slug.value.trim().toLowerCase(),
    category: elements.categoryField.value, state: elements.state.value,
    description: elements.description.value.trim(), rootCause: elements.rootCause.value.trim(),
  };
  try {
    if (elements.id.value) {
      const result = updateService(elements.id.value, values);
      state = loadState();
      render();
      elements.dialog.close();
      showToast(result.stateChanged ? 'Service updated; incident added to timeline.' : 'Service updated successfully.');
    } else {
      createService(values);
      state = loadState();
      render();
      elements.dialog.close();
      showToast('Service added to inventory.');
    }
  } catch (error) {
    elements.formError.textContent = error.message;
  }
}
function confirmAction(title, copy, acceptLabel, action) {
  elements.confirmTitle.textContent = title;
  elements.confirmCopy.textContent = copy;
  elements.confirmAccept.textContent = acceptLabel;
  pendingConfirmation = action;
  elements.confirm.showModal();
}
function doDelete(id) {
  const service = state.services.find((item) => item.id === id);
  if (!service) return;
  elements.dialog.close();
  confirmAction('Delete this service?', `${service.name} will be removed from the inventory. Its incident history remains in the timeline.`, 'Delete service', () => {
    try {
      deleteService(id);
      state = loadState();
      render();
      showToast('Service removed. Incident history was preserved.');
    } catch (error) { showToast(error.message, true); }
  });
}
function exportJson() {
  const blob = new Blob([exportState()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `infra-ops-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('Inventory and incident history exported.');
}
async function importJson(file) {
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('File is too large. Choose a JSON backup under 5 MB.');
    const imported = importState(await file.text());
    state = imported;
    showAllIncidents = false;
    render();
    showToast(`Imported ${state.services.length} services and ${state.incidents.length} incident events.`);
  } catch (error) {
    showToast(error.message, true);
  } finally {
    elements.importFile.value = '';
  }
}
function closeOpenMenus(except = null) {
  document.querySelectorAll('.row-menu').forEach((menu) => { if (menu !== except) menu.remove(); });
  document.querySelectorAll('[data-action="menu"]').forEach((button) => {
    if (!except || button.dataset.id !== except.dataset.owner) button.setAttribute('aria-expanded', 'false');
  });
}
function toggleMenu(button) {
  const id = button.dataset.id;
  const row = button.closest('.service-row');
  const existing = row.querySelector('.row-menu');
  closeOpenMenus();
  if (existing) return;
  const menu = document.createElement('div');
  menu.className = 'row-menu';
  menu.dataset.owner = id;
  menu.innerHTML = '<button type="button" data-menu-action="edit">Edit details</button><button type="button" data-menu-action="delete" class="menu-delete">Delete service</button>';
  button.setAttribute('aria-expanded', 'true');
  button.parentElement.append(menu);
}

$('#add-service').addEventListener('click', () => openForm());
$('#service-form').addEventListener('submit', handleSave);
$('.dialog-close').addEventListener('click', () => elements.dialog.close());
$('.dialog-cancel').addEventListener('click', () => elements.dialog.close());
elements.dialog.addEventListener('click', (event) => { if (event.target === elements.dialog) elements.dialog.close(); });
elements.name.addEventListener('input', () => {
  if (!slugEdited) elements.slug.value = makeSlug(elements.name.value);
  if (elements.name.getAttribute('aria-invalid')) $('#name-error').textContent = '';
});
elements.slug.addEventListener('input', () => { slugEdited = true; });
elements.slug.addEventListener('blur', () => { elements.slug.value = makeSlug(elements.slug.value); });
$('#service-status').addEventListener('change', () => {
  const service = state.services.find((item) => item.id === elements.id.value);
  elements.rootCauseWrap.hidden = !service || elements.state.value === service.state;
});
elements.list.addEventListener('click', (event) => {
  const clear = event.target.closest('[data-action="clear"]');
  if (clear) { clearFilters(); return; }
  const button = event.target.closest('[data-action="menu"]');
  if (button) { toggleMenu(button); return; }
  const menuAction = event.target.closest('[data-menu-action]');
  if (menuAction) {
    const id = menuAction.closest('.row-menu').dataset.owner;
    closeOpenMenus();
    const service = state.services.find((item) => item.id === id);
    if (menuAction.dataset.menuAction === 'edit' && service) openForm(service);
    if (menuAction.dataset.menuAction === 'delete') doDelete(id);
    return;
  }
  const row = event.target.closest('[data-service-row]');
  if (row && !event.target.closest('button')) {
    const service = state.services.find((item) => item.id === row.dataset.serviceRow);
    if (service) openForm(service);
  }
});
function clearFilters() {
  elements.search.value = '';
  elements.category.value = '';
  elements.status.value = '';
  renderServices();
}
$('#clear-filters').addEventListener('click', clearFilters);
elements.search.addEventListener('input', renderServices);
elements.category.addEventListener('change', renderServices);
elements.status.addEventListener('change', renderServices);
document.addEventListener('click', (event) => { if (!event.target.closest('.row-actions')) closeOpenMenus(); });
$('#delete-service').addEventListener('click', () => doDelete(elements.id.value));
$('#export-button').addEventListener('click', exportJson);
$('#import-button').addEventListener('click', () => elements.importFile.click());
elements.importFile.addEventListener('change', () => importJson(elements.importFile.files?.[0]));
$('#show-all-incidents').addEventListener('click', () => { showAllIncidents = !showAllIncidents; renderTimeline(); });
$('#reset-data').addEventListener('click', () => confirmAction('Reset local data?', 'This replaces your current inventory and incident history with the original demo data.', 'Reset data', () => {
  state = resetState(); showAllIncidents = false; render(); showToast('Demo inventory and incident history restored.');
}));
$('#reset-link').addEventListener('click', () => $('#reset-data').click());
$('#confirm-cancel').addEventListener('click', () => { pendingConfirmation = null; elements.confirm.close(); });
$('#confirm-accept').addEventListener('click', () => {
  const action = pendingConfirmation;
  pendingConfirmation = null;
  elements.confirm.close();
  action?.();
});
elements.confirm.addEventListener('click', (event) => { if (event.target === elements.confirm) { pendingConfirmation = null; elements.confirm.close(); } });
window.addEventListener('storage', (event) => {
  if (event.key === 'infra-ops-workbench.state.v1') { state = loadState(); render(); showToast('Data refreshed from another tab.'); }
});

render();
window.setInterval(() => { renderKpis(); renderServices(); renderTimeline(); }, 60_000);
