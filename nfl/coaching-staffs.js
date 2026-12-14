(() => {
  const form = document.getElementById('controls');
  const search = document.getElementById('search');
  const division = document.getElementById('division');
  const sort = document.getElementById('sort');
  const count = document.getElementById('count');
  const empty = document.getElementById('empty');
  const teams = document.getElementById('teams');
  const clean = text => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const rows = Array.from(teams.rows, row => ({
    row,
    team: row.dataset.team,
    division: row.dataset.division,
    haystack: clean(row.textContent),
    years: Array.from(row.cells).slice(1).map(cell => Number(cell.dataset.year) || null)
  }));
  function render() {
    const query = clean(search.value).split(' ').filter(Boolean);
    const choice = sort.value.split(':');
    const byTeam = (a, b) => a.team.localeCompare(b.team, 'en-US');
    const ordered = [...rows].sort((a, b) => {
      if (choice[0] === 'team') return byTeam(a, b);
      if (choice[0] === 'division') return a.division.localeCompare(b.division, 'en-US') || byTeam(a, b);
      const index = Number(choice[0]);
      const ay = a.years[index], by = b.years[index];
      if (ay === null || by === null) return Number(ay === null) - Number(by === null) || byTeam(a, b);
      return (choice[1] === 'desc' ? by - ay : ay - by) || byTeam(a, b);
    });
    const fragment = document.createDocumentFragment();
    let visible = 0;
    for (const item of ordered) {
      const matches = (!division.value || item.division === division.value) &&
        query.every(term => item.haystack.includes(term));
      item.row.hidden = !matches;
      if (matches) visible++;
      fragment.append(item.row);
    }
    teams.append(fragment);
    count.textContent = visible === rows.length ? visible + ' teams' : visible + ' of ' + rows.length + ' teams';
    empty.hidden = visible !== 0;
  }
  form.addEventListener('submit', event => event.preventDefault());
  search.addEventListener('input', render);
  division.addEventListener('change', render);
  sort.addEventListener('change', render);
  form.hidden = false;
})();
