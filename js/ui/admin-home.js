/** Shared task names keep the home page and navigation consistent. */
export const ADMIN_TAB_LABELS = {
  home: 'Admin home', week: 'Weekly schedules', charts: 'Seasonal charts',
  generate: 'Print layouts', saved: 'Saved copies', posters: 'Special schedules',
  status: 'Website schedule status', traffic: 'Site statistics',
  preview: 'Website preview', calendar: 'Shul Updates',
  donations: 'Donation checkout preview',
  settings: 'Schedule settings',
  guide: 'Help & instructions', program: 'Offline program',
};

export const ADMIN_NAV_SECTIONS = [
  { title: 'Schedules', description: 'View times and prepare charts for printing.', items: [
    { tab: 'week', icon: 'week', description: 'Browse the weekday and Shabbos schedules, one week at a time.' },
    { tab: 'charts', icon: 'generate', description: 'View seasonal charts, adjust print layouts, and reopen saved copies.' },
    { tab: 'posters', icon: 'posters', description: 'View and print Yom Tov, fast day, and other special schedules.' },
  ] },
  { title: 'Website & screen', description: 'Manage what people see and read.', items: [
    { tab: 'calendar', icon: 'calendar', description: 'Read and manage private messages from the shul.' },
    { tab: 'preview', icon: 'site', description: 'Choose a date and time to see how the congregation website will look.' },
    { tab: 'donations', icon: 'donations', description: 'Try the proposed card and ACH donation form. Preview only, no payments.' },
    { href: '/admin/display/', label: 'Shul Screen View controls', icon: 'screen', description: 'Edit announcements, Parnes Hayom, screen settings, and date previews.' },
    { href: '/texts/', label: 'Schedule messages', icon: 'texts', description: 'Prepare and copy schedule messages to share.' },
    { href: '/seats/', label: 'Seats', icon: 'generate', description: 'Arrange tables, assign names, and print the shul seating plan.' },
    { href: '/yahrzeits/', label: 'Yahrzeit Calendar', icon: 'calendar', description: 'Track members’ yahrzeits using their Hebrew dates.' },
    { tab: 'status', icon: 'status', description: 'Check which schedules are showing on the website and when they change.' },
    { tab: 'traffic', icon: 'traffic', description: 'Review website views, visits, traffic sources, and admin activity for the same date range.' },
  ] },
  { title: 'Settings & help', description: 'Adjust schedules and find instructions.', items: [
    { tab: 'settings', icon: 'settings', description: 'Change local schedule rules and print preferences, or save a backup.' },
    { tab: 'guide', icon: 'guide', description: 'Find printing instructions, saved-copy help, and the offline program.' },
  ] },
];

/** No live status is inferred here. Each task opens its own source of information. */
export function renderAdminHome(container, onOpenTab) {
  const admHomeLink = (item) => `<a class="admin-home-task" href="${item.tab ? `#${item.tab}` : item.href}"${item.tab ? ` data-admin-tab="${item.tab}"` : ''}>
    <span class="admin-home-task-title">${item.tab ? ADMIN_TAB_LABELS[item.tab] : item.label}<span aria-hidden="true">&rarr;</span></span>
    <span class="admin-home-task-description">${item.description}</span>
  </a>`;
  container.innerHTML = `<div class="admin-home">
    <header class="admin-home-heading">
      <p class="admin-home-eyebrow">Bais Medrash of Lakewood Commons</p>
      <h2>Admin home</h2>
      <p>Schedules, announcements, and the tools that keep the shul informed.</p>
      <div class="admin-home-quick-links">
        <a class="admin-home-primary" href="/admin/display/">Shul Screen View controls <span aria-hidden="true">&rarr;</span></a>
        <a href="/tv/">Shul Screen View</a>
        <a href="/">Open website</a>
      </div>
    </header>
    <div class="admin-home-grid">${ADMIN_NAV_SECTIONS.map((section) => `<section class="admin-home-section">
      <header><h3>${section.title}</h3><p>${section.description}</p></header>
      ${section.items.map(admHomeLink).join('')}
      ${section.title === 'Schedules' ? '<div class="admin-home-secondary"><a href="#generate" data-admin-tab="generate">Print layouts</a><a href="#saved" data-admin-tab="saved">Saved copies</a></div>' : ''}
    </section>`).join('')}</div>
    <p class="admin-home-note">Saved copies and schedule settings are kept in this browser. Use Schedule settings to export a backup. Screen announcements are managed separately in Shul Screen View controls.</p>
  </div>`;
  container.querySelectorAll('[data-admin-tab]').forEach((link) => link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpenTab(link.dataset.adminTab);
  }));
}
