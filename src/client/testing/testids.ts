/**
 * UI-automation test-id registry — the single source of truth for every
 * `data-testid` in the application. See docs/ui-automation.md for the full
 * conventions (naming, stability guarantees, ARIA-first selector guidance).
 *
 * Rules:
 *   - Never write a `data-testid` string inline in a component; add it here.
 *   - Format: `{page}.{section}.{element}`, kebab-case segments.
 *   - Dynamic ids (per-entity elements) are factory functions taking the
 *     entity id, e.g. `TESTID.todos.item(todo.id)`.
 */
export const TESTID = {
  app: {
    header: 'app.header',
    /** The service name in the header — a link home. */
    homeLink: 'app.header.home-link',
    /** Kept from the old header nav; the link now sits in the footer's bottom line. */
    navDesignSystem: 'app.nav.design-system',
    themeToggle: 'app.controls.theme-toggle',
    designToggle: 'app.controls.design-toggle',
    localeSelect: 'app.controls.locale-select',
    account: {
      signIn: 'app.account.sign-in',
      signUp: 'app.account.sign-up',
      user: 'app.account.user',
      signOut: 'app.account.sign-out',
    },
    footer: 'app.footer',
    /** The <ul> of services rendered from /sitemap.json (absent while loading). */
    footerServices: 'app.footer.services',
    footerGithub: 'app.footer.github',
    footerCopyright: 'app.footer.copyright',
    /** The bottom line's links: the design system, then terms and privacy. */
    footerLegal: 'app.footer.legal',
  },
  login: {
    page: 'login.page',
    disabled: 'login.disabled',
    form: 'login.form',
    userId: 'login.user-id',
    submit: 'login.submit',
    signUpLink: 'login.sign-up-link',
    expired: 'login.expired',
    returning: 'login.returning',
  },
  signUp: {
    page: 'sign-up.page',
    disabled: 'sign-up.disabled',
    form: 'sign-up.form',
    userId: 'sign-up.user-id',
    displayName: 'sign-up.display-name',
    bio: 'sign-up.bio',
    error: 'sign-up.error',
    submit: 'sign-up.submit',
    loginLink: 'sign-up.login-link',
    expired: 'sign-up.expired',
    returning: 'sign-up.returning',
  },
  logout: {
    page: 'logout.page',
    confirm: 'logout.confirm',
    cancel: 'logout.cancel',
    notSignedIn: 'logout.not-signed-in',
    loginLink: 'logout.login-link',
    expired: 'logout.expired',
    signingOut: 'logout.signing-out',
  },
  loggedOut: {
    page: 'logged-out.page',
    done: 'logged-out.done',
    homeLink: 'logged-out.home-link',
    loginLink: 'logged-out.login-link',
  },
  account: {
    page: 'account.page',
    disabled: 'account.disabled',
    signIn: 'account.sign-in',
    signUp: 'account.sign-up',
    user: 'account.user',
    signOut: 'account.sign-out',
    /** The profile pictures section; a slot is `default` (the member's own) or a service id. */
    pictures: 'account.pictures',
    pictureError: 'account.picture.error',
    picture: (slot: string) => `account.picture.${slot}`,
    pickPreset: (slot: string) => `account.picture.${slot}.pick`,
    preset: (slot: string, preset: string) => `account.picture.${slot}.preset.${preset}`,
    upload: (slot: string) => `account.picture.${slot}.upload`,
    uploadInput: (slot: string) => `account.picture.${slot}.upload-input`,
    useOwn: (slot: string) => `account.picture.${slot}.use-own`,
  },
  todos: {
    page: 'todos.page',
    createForm: 'todos.create.form',
    createInput: 'todos.create.input',
    createSubmit: 'todos.create.submit',
    guestHint: 'todos.guest-hint',
    filterStatus: 'todos.filter.status',
    sortBy: 'todos.sort.by',
    list: 'todos.list',
    item: (id: string) => `todos.item.${id}`,
    itemToggle: (id: string) => `todos.item.${id}.toggle`,
    itemDelete: (id: string) => `todos.item.${id}.delete`,
    loading: 'todos.loading',
    error: 'todos.error',
    errorRetry: 'todos.error.retry',
    empty: 'todos.empty',
    totalCount: 'todos.total-count',
    pagination: 'todos.pagination',
    paginationPrev: 'todos.pagination.prev',
    paginationNext: 'todos.pagination.next',
    paginationStatus: 'todos.pagination.status',
  },
  uploads: {
    section: 'uploads.section',
    guestHint: 'uploads.guest-hint',
    input: 'uploads.input',
    uploading: 'uploads.uploading',
    error: 'uploads.error',
    list: 'uploads.list',
    item: (id: string) => `uploads.item.${id}`,
    itemLink: (id: string) => `uploads.item.${id}.link`,
    itemDelete: (id: string) => `uploads.item.${id}.delete`,
  },
  home: {
    page: 'home.page',
    chat: {
      panel: 'home.chat.panel',
      status: 'home.chat.status',
      participants: 'home.chat.participants',
      log: 'home.chat.log',
      message: (seq: number) => `home.chat.message.${seq}`,
      empty: 'home.chat.empty',
      form: 'home.chat.form',
      input: 'home.chat.input',
      send: 'home.chat.send',
    },
  },
  designSystem: {
    page: 'design-system.page',
    section: (name: string) => `design-system.section.${name}`,
    overlay: {
      openModal: 'design-system.overlay.open-modal',
      openSheet: 'design-system.overlay.open-sheet',
      openSidebar: 'design-system.overlay.open-sidebar',
      modal: 'design-system.overlay.modal',
      sheet: 'design-system.overlay.sheet',
      sidebar: 'design-system.overlay.sidebar',
      /* Opened from inside the modal — the nesting the stack has to survive. */
      nest: 'design-system.overlay.nest',
      confirm: 'design-system.overlay.confirm',
      confirmYes: 'design-system.overlay.confirm.yes',
      confirmNo: 'design-system.overlay.confirm.no',
      save: 'design-system.overlay.save',
      result: 'design-system.overlay.result',
      /* The declarative door — an inline sidebar is layout, not a popup. */
      inline: 'design-system.overlay.inline',
      inlineToggle: 'design-system.overlay.inline.toggle',
    },
  },
  notFound: {
    page: 'not-found.page',
    homeLink: 'not-found.home-link',
  },
} as const;
