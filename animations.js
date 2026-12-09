// Native GIF images only. Keep off-screen animations on their still images.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const animations = new Map();
const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const entry of entries) {
    const state = animations.get(entry.target);
    state.visible = entry.isIntersecting;
    state.update();
  }
}) : {observe() {}};
for (const element of document.querySelectorAll('.animation')) {
  const image = element.querySelector('img');
  const button = element.querySelector('button');
  const bounds = element.getBoundingClientRect();
  const state = {enabled: !reducedMotion.matches,
    visible: bounds.bottom > 0 && bounds.top < innerHeight};
  state.update = () => {
    const source = state.enabled && state.visible ? element.dataset.gif : element.dataset.still;
    if (image.getAttribute('src') !== source) image.src = source;
    button.textContent = state.enabled ? 'Pause GIF' : 'Animate GIF';
    button.setAttribute('aria-pressed', String(state.enabled));
  };
  button.addEventListener('click', () => {
    state.enabled = !state.enabled;
    state.update();
  });
  animations.set(element, state);
  state.update();
  observer.observe(element);
}
reducedMotion.addEventListener('change', () => {
  for (const state of animations.values()) {
    state.enabled = !reducedMotion.matches;
    state.update();
  }
});
