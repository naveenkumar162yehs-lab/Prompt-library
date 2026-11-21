/**
 * Static Nebula Environment
 *
 * The nebula background is intentionally static (spec 2.1): no parallax,
 * no pointer response, no scroll motion and no animation loop. The only
 * work done here is placing the authoritative asset and a fixed starfield.
 * Exports keep their names so existing callers are unaffected.
 */

import nebulaPortraitUrl from './assets/nebula.jpg';
import nebulaLandscapeUrl from './assets/nebula-landscape.jpg';

let ambientEl = null;

export function setAtmosphereTheme(theme) {
  if (!ambientEl) return;
  ambientEl.dataset.theme = theme;
}

// Retained for API compatibility. The background does not respond to scroll.
export function setAtmosphereScroll() {}

function generateStardust(container) {
  if (!container) return;
  // Deterministic, static starfield (no twinkle animation)
  const starCount = 65;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 1000 1000');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.position = 'absolute';
  svg.style.inset = '0';
  svg.style.pointerEvents = 'none';

  let stars = '';
  let seed = 42;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  }

  for (let i = 0; i < starCount; i++) {
    const cx = (random() * 1000).toFixed(1);
    const cy = (random() * 1000).toFixed(1);
    const r = (random() * 1.2 + 0.3).toFixed(2);
    const opacity = (random() * 0.6 + 0.25).toFixed(2);
    const isAmber = random() > 0.75;
    const fill = isAmber ? '#f6c77b' : '#ffffff';
    stars += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" opacity="${opacity}" />`;
  }
  svg.innerHTML = stars;
  container.appendChild(svg);
}

export function initAtmosphere() {
  ambientEl = document.getElementById('ambient');
  if (!ambientEl) return;

  const nebulaLayerEl = ambientEl.querySelector('.nebula-primary');
  const stardustEl = ambientEl.querySelector('.nebula-stardust-canvas');

  if (nebulaLayerEl) {
    nebulaLayerEl.style.transform = 'none';
    // Landscape screens get the landscape master; portrait screens keep the portrait master
    const landscapeQuery = window.matchMedia('(orientation: landscape)');
    const applyNebula = () => {
      nebulaLayerEl.style.backgroundImage =
        `url(${landscapeQuery.matches ? nebulaLandscapeUrl : nebulaPortraitUrl})`;
    };
    applyNebula();
    landscapeQuery.addEventListener('change', applyNebula);
  }
  // The procedural starfield overlay is removed: the nebula master carries its own, tamed stars,
  // and extra dots on top read as unwanted marks.
  if (stardustEl) {
    stardustEl.remove();
  }
}
