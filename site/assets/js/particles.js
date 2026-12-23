// Ambient Minecraft particles: a few two-tone pixel squares drifting up
// the page (CSS-only motion, transform/opacity, off under reduced-motion).
// Shared by home, reels, and about.

export function initParticles() {
  const root = document.getElementById('page-particles');
  if (!root || root.childElementCount > 0) return;
  for (let i = 0; i < 16; i += 1) {
    const particle = document.createElement('span');
    const tone = i % 3 === 1 ? ' home-particle--g' : i % 3 === 2 ? ' home-particle--v' : '';
    particle.className = `home-particle${tone}`;
    particle.style.setProperty('--x', `${((i * 61) % 97) + 1}%`);
    particle.style.setProperty('--d', `${9 + (i % 5) * 1.8}s`);
    particle.style.setProperty('--dl', `${-((i * 7) % 11)}s`);
    root.append(particle);
  }
}
