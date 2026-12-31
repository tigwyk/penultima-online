// Players write much of what is shown here, so all of it only ever goes into textContent.
const $ = (selector) => document.querySelector(selector);
const when = (time) => new Date(time).toLocaleString();

function say(text) {
  $('#message').textContent = text;
}

async function get(path) {
  const response = await fetch(`/api/admin/${path}`);
  const body = await response.json();
  if (response.ok) return body;
  say(body.error);
  return null;
}

async function post(action, body) {
  const response = await fetch(`/api/admin/${action}`, { method: 'POST', body: JSON.stringify(body) });
  const { error } = await response.json();
  await refresh();
  say(error ?? 'Done.');
  return response.ok;
}

function element(tag, ...content) {
  const made = document.createElement(tag);
  made.append(...content.map((part) => (part instanceof Node ? part : String(part ?? ''))));
  return made;
}

function button(text, onClick) {
  const made = element('button', text);
  made.type = 'button';
  made.addEventListener('click', onClick);
  return made;
}

function fill(table, headings, rows, none) {
  table.replaceChildren(
    ...(rows.length ? [element('tr', ...headings.map((heading) => element('th', heading)))] : [element('tr', element('td', none))]),
    ...rows.map((cells) => element('tr', ...cells.map((cell) => element('td', cell)))),
  );
}

function lines(list) {
  const made = element('div', ...list.map(({ time, name, receiver, x, y, text }) => element('p', `${when(time)} (${x}, ${y}) ${name}${receiver ? ` to ${receiver.startsWith('[') ? receiver : `${receiver} alone`}` : ''}: ${text}`)));
  made.className = 'lines';
  if (!list.length) made.textContent = 'Nothing was said.';
  return made;
}

function report({ id, created, reporter_name: from, reported_name: about, reason, closed, lines: heard }) {
  return element('section', element('h3', `${about}, reported by ${from}, ${when(created)}${closed ? ' (closed)' : ''}`), element('p', reason), lines(heard),
    ...(closed ? [] : [button('Close', () => post('close-report', { id })), ' ', button(`Show the account of ${about}`, () => show(about))]));
}

async function show(of) {
  const account = await get(`account?of=${encodeURIComponent(of)}`);
  if (!account) return;
  const deeds = element('table');
  fill(deeds, ['Time', 'What', 'Details', 'Reason'], account.deeds.map((deed) => [when(deed.time), deed.action, deed.detail, deed.reason]), 'Nothing was done to it.');
  $('#account').replaceChildren(
    element('p', `Number ${account.id}, ${account.email}, since ${when(account.created)}${account.admin ? ', an admin' : ''}.`),
    element('p', `Characters: ${account.characters.map(({ name, present }) => name + (present ? ' (in the world)' : '')).join(', ') || 'none'}.`),
    element('p', account.ban ? `Banned ${account.ban.until ? `until ${when(account.ban.until)}` : 'for good'}: ${account.ban.reason}` : 'Not banned.'),
    deeds, ...account.reports.map(report),
  );
  $('#account').scrollIntoView();
}

async function refresh() {
  const all = await get('overview');
  if (!all) return;
  $('#reports').replaceChildren(...(all.reports.length ? all.reports.map(report) : [element('p', 'None.')]));
  fill($('#present'), ['Name', 'Account', 'Place', ''], all.present.map(({ name, account, x, y, seconds }) =>
    [button(name, () => show(name)), account, `${x}, ${y}`, seconds === null ? '' : `lingers for ${seconds} s`]), 'Nobody.');
  fill($('#uninvited'), ['Address', 'Asked', ''], all.uninvited.map(({ email, asked }) => [email, when(asked), button('Invite', () => post('invite', { email }))]), 'Nobody.');
  fill($('#invitations'), ['Address', 'Since', ''], all.invitations.map(({ email, created }) => [email, when(created), button('Take back', () => post('uninvite', { email }))]), 'Nobody.');
  fill($('#log'), ['Time', 'Admin', 'What', 'Account', 'Details', 'Reason'], all.log.map((deed) => [when(deed.time), deed.admin, deed.action, deed.account, deed.detail, deed.reason]), 'Nothing.');
  $('#restart').textContent = all.restartsIn === null ? 'No restart is planned.' : `The world restarts in ${all.restartsIn} s.`;
}

for (const form of document.querySelectorAll('form')) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    // Written in this browser's time.
    for (const name of ['until', 'from', 'to']) if (values[name]) values[name] = new Date(values[name]).toISOString();
    if (form.id === 'find') await show(values.of);
    else if (form.id === 'plan') await post('restart', { seconds: Math.max(1, Math.round(values.minutes * 60)) });
    else if (form.id === 'chat') {
      const found = await get(`chat?${new URLSearchParams(values)}`);
      if (!found) return;
      $('#lines').hidden = false;
      $('#lines').replaceChildren(...lines(found.lines).childNodes);
      say(found.lines.length === found.most ? `Only the last ${found.most} lines are shown. Choose a shorter time.` : `${found.lines.length} lines.`);
    } else if (await post(form.dataset.action, values)) form.reset();
  });
}
$('#cancel').addEventListener('click', () => post('restart', { seconds: null }));
$('#refresh').addEventListener('click', refresh);

const local = (time) => new Date(time - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
$('#chat [name=from]').value = local(Date.now() - 60 * 60_000);
$('#chat [name=to]').value = local(Date.now() + 60 * 60_000);
refresh();
