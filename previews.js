// Only video playback controls; no synth or renderer runs on the public site.
const previews = [...document.querySelectorAll('.preview')];
const videos = previews.map(p => p.querySelector('video'));
for (const preview of previews) {
  const video = preview.querySelector('video');
  const button = preview.querySelector('button');
  const label = button.querySelector('span');
  button.addEventListener('click', async () => {
    button.disabled = true;
    label.textContent = 'Loading…';
    for (const other of videos) if (other !== video) other.pause();
    try {
      await video.play();
      video.hidden = false;
      button.hidden = true;
    } catch {
      button.disabled = false;
      label.textContent = 'Try again';
    }
  });
  video.addEventListener('ended', () => {
    video.hidden = true;
    button.hidden = false;
    button.disabled = false;
    label.textContent = '▶ Play again';
  });
}
const observer = new IntersectionObserver(entries => {
  for (const entry of entries) if (!entry.isIntersecting) {
    const video = entry.target.querySelector('video');
    if (document.fullscreenElement !== video) video.pause();
  }
});
previews.forEach(p => observer.observe(p));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) videos.forEach(v => v.pause());
});
