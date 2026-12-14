(() => {
  const form = document.getElementById('controls');
  const search = document.getElementById('search');
  const division = document.getElementById('division');
  const sort = document.getElementById('sort');
  const count = document.getElementById('count');
  const empty = document.getElementById('empty');
  const teams = document.getElementById('teams');
  const headers = Array.from(document.querySelectorAll('thead button[data-sort]'));
  const clean = text => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const compare = (a, b) => a.localeCompare(b, 'en-US', {sensitivity:'base'});
  const rows = Array.from(teams.rows, row => {
    const keys = {team: row.dataset.team, average: Number(row.cells[10].dataset.average)};
    for (let i = 0; i < 4; i++) {
      keys['year' + i] = Number(row.cells[3 + 2 * i].dataset.year) || null;
    }
    return {row, keys, division: row.dataset.division, haystack: clean(row.textContent)};
  });
  function render() {
    const query = clean(search.value).split(' ').filter(Boolean);
    const [key, direction] = sort.value.split(':');
    const byTeam = (a, b) => compare(a.keys.team, b.keys.team);
    const ordered = [...rows].sort((a, b) => {
      if (key === 'division') return compare(a.division, b.division) * (direction === 'desc' ? -1 : 1) || byTeam(a, b);
      const av = a.keys[key], bv = b.keys[key];
      if (av == null || bv == null) return Number(av == null) - Number(bv == null) || byTeam(a, b);
      const delta = typeof av === 'number' ? av - bv : compare(av, bv);
      return delta * (direction === 'desc' ? -1 : 1) || byTeam(a, b);
    });
    const fragment = document.createDocumentFragment();
    let visible = 0;
    for (const item of ordered) {
      const matches = (!division.value || item.division === division.value) && query.every(term => item.haystack.includes(term));
      item.row.hidden = !matches;
      if (matches) visible++;
      fragment.append(item.row);
    }
    teams.append(fragment);
    count.textContent = visible === rows.length ? visible + ' teams' : visible + ' of ' + rows.length + ' teams';
    empty.hidden = visible !== 0;
    for (const button of headers) {
      if (button.dataset.sort === key) button.parentElement.setAttribute('aria-sort', direction === 'desc' ? 'descending' : 'ascending');
      else button.parentElement.removeAttribute('aria-sort');
    }
  }
  for (const button of headers) {
    button.disabled = false;
    button.addEventListener('click', () => {
      const key = button.dataset.sort;
      sort.value = key + (sort.value === key + ':asc' ? ':desc' : ':asc');
      render();
    });
  }
  for (const label of document.querySelectorAll('thead th[data-sort-hit]')) {
    const control = headers.find(button => button.dataset.sort === label.dataset.sortHit);
    if (control) {
      label.classList.add('sort-hit');
      label.addEventListener('click', () => control.click());
    }
  }
  const narrow = window.matchMedia('(max-width:930px)');
  const syncFocus = () => headers.forEach(button => { button.tabIndex = narrow.matches ? -1 : 0; });
  narrow.addEventListener('change', syncFocus);
  syncFocus();
  form.addEventListener('submit', event => event.preventDefault());
  search.addEventListener('input', render);
  division.addEventListener('change', render);
  sort.addEventListener('change', render);
  form.hidden = false;
})();
