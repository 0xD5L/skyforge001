import { MenuInput } from './ui/kit.js';
import { flightScale } from './world-coordinates.js';

const lastRoute = 'skyforge.world-flight.airports.v1';

function airportOption(airport) {
  return new Option(airport.city + ' (' + airport.code + ') — ' + airport.name, airport.id);
}

export async function chooseFlight() {
  const response = await fetch(new URL('../assets/world-flight/airports.json', import.meta.url));
  if (!response.ok) throw new Error('Could not load the airport list. Reload World Flight to try again.');
  const airports = await response.json();
  const byId = new Map(airports.map(airport => [airport.id, airport]));
  const form = document.getElementById('world-source');
  const { departure, destination, key } = form.elements;
  const local = document.getElementById('world-offline');
  const stream = form.querySelector('button[type="submit"]');
  const preview = document.getElementById('world-route-preview');
  const groups = ['Nigeria', 'International'].map(label => {
    const group = document.createElement('optgroup');
    group.label = label;
    destination.append(group);
    return group;
  });
  for (const airport of airports) {
    const domestic = airport.country === 'Nigeria';
    if (domestic) departure.add(airportOption(airport));
    const option = airportOption(airport);
    if (!domestic) option.text += ' · ' + airport.country;
    groups[domestic ? 0 : 1].append(option);
  }
  try {
    const saved = JSON.parse(localStorage.getItem(lastRoute));
    if (byId.get(saved?.from)?.country === 'Nigeria') departure.value = saved.from;
    if (byId.has(saved?.to)) destination.value = saved.to;
  } catch { /* Storage is optional in private sessions. */ }

  function refresh() {
    if (departure.value && destination.value === departure.value) destination.value = '';
    for (const option of destination.options) option.disabled = Boolean(option.value && option.value === departure.value);
    const from = byId.get(departure.value), to = byId.get(destination.value);
    local.disabled = !(from && to);
    stream.disabled = local.disabled || !key.value.trim();
    preview.textContent = '';
    if (from && to) {
      const {mx, mz} = flightScale(from.lat);
      const km = Math.round(Math.hypot((to.lon-from.lon)*mx, (to.lat-from.lat)*mz)/1000);
      preview.textContent = from.code + ' → ' + to.code + ' · ' + km.toLocaleString() + ' km';
    }
  }
  form.addEventListener('input',refresh);
  form.addEventListener('change',refresh);
  refresh();
  form.hidden = false;
  departure.focus();
  return new Promise(resolve => {
    let ready = false;
    const menu = new MenuInput(action => {
      if (!ready) return;
      const controls = [...form.querySelectorAll('select,input,button,a')].filter(el => !el.disabled);
      const focused = document.activeElement;
      const index = controls.indexOf(focused);
      if (action === 'up' || action === 'down') {
        const step = action === 'up' ? -1 : 1;
        controls[(index + step + controls.length) % controls.length].focus();
      } else if ((action === 'left' || action === 'right') && focused instanceof HTMLSelectElement) {
        const options = [...focused.options].filter(o => o.value && !o.disabled);
        const index = options.findIndex(o => o.selected);
        focused.value = options[index < 0 ? 0 : (index + (action === 'right' ? 1 : -1) + options.length) % options.length].value;
        refresh();
      } else if (action === 'confirm') {
        if (focused instanceof HTMLSelectElement) controls[(index+1)%controls.length].focus();
        else focused?.click();
      } else if (action === 'back') form.querySelector('a').click();
    }, { keyboard: false });
    ready = true;
    function finish(apiKey) {
      const from = byId.get(departure.value), to = byId.get(destination.value);
      if (!from || !to || from.id === to.id) return;
      try { localStorage.setItem(lastRoute, JSON.stringify({from:from.id,to:to.id})); } catch {}
      menu.dispose();
      form.hidden = true;
      key.value = '';
      resolve({from, to, key: apiKey, start: form.elements.scene.value});
    }
    local.onclick = () => finish('');
    form.onsubmit = event => {
      event.preventDefault();
      if (key.value.trim()) finish(key.value.trim());
      else finish('');
    };
  });
}
