// the hamburger menu (works the same on every page)
(function () {
    const toggle = document.querySelector('.menu-toggle');
    const panel = document.getElementById('site-menu');
    const backdrop = document.querySelector('.menu-backdrop');
    const closeBtn = panel && panel.querySelector('.menu-close');
    if (!toggle || !panel || !backdrop) return;

    function openMenu() {
        panel.classList.add('open');
        backdrop.hidden = false;
        document.body.classList.add('menu-open');
        toggle.setAttribute('aria-expanded', 'true');
        toggle.setAttribute('aria-label', 'Close menu');
        const first = panel.querySelector('a, button.menu-item');
        if (first) first.focus();
    }

    function closeMenu(returnFocus = true) {
        panel.classList.remove('open');
        backdrop.hidden = true;
        document.body.classList.remove('menu-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Open menu');
        if (returnFocus) toggle.focus();
    }

    toggle.addEventListener('click', () => 
        panel.classList.contains('open') ? closeMenu() : openMenu());
    if (closeBtn) closeBtn.addEventListener('click', () => closeMenu());
    backdrop.addEventListener('click', () => closeMenu());
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && panel.classList.contains('open')) closeMenu();
    });
    // Chossing a link or button inside the menu closes it 
    panel.addEventListener('click', e => {
        if(e.target.closest('a, button.menu-item')) closeMenu(false);
    });
})();