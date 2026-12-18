import { jeton } from "../design/jetons";

// Silhouettes des familles de la démo locale. Le catalogue connecté garde
// les photos de la boutique. Pas de libellé incrusté dans les miniatures.
function silhouette(type: string) {
  if (/canapé|fauteuil/i.test(type))
    return '<path d="M37 110V83Q37 74 47 74H153Q163 74 163 83V110M100 74V107M50 107H150M51 130H149M40 143V149M160 143V149"/><rect x="28" y="101" width="144" height="42" rx="8"/><path d="M50 142V109Q50 104 45 102M150 142V109Q150 104 155 102"/>';

  if (/suspension|luminaire/i.test(type))
    return '<path d="M100 0V72M94 82V74H106V82M40 111Q100 50 160 111Z"/><ellipse cx="100" cy="111" rx="60" ry="7"/><path d="M88 118C91 132 109 132 112 118M65 107Q78 90 94 82M135 107Q122 90 106 82"/>';

  if (/table (à|d)|^table/i.test(type))
    return '<ellipse cx="100" cy="84" rx="64" ry="18"/><path d="M36 84V90C36 114 164 114 164 90V84M91 109Q93 146 73 148Q100 156 127 148Q107 146 109 109"/>';

  if (/chaise|tabouret/i.test(type))
    return '<path d="M71 83L65 151M129 83L135 151M82 88L78 155M118 88L122 155M71 114Q100 124 129 114"/><ellipse cx="100" cy="80" rx="37" ry="10"/><path d="M63 80V74A37 10 0 0 1 137 74V80"/>';

  if (/lampe|lampadaire/i.test(type))
    return '<path d="M55 99A45 45 0 0 1 145 99ZM94 100V140L77 145V149H123V145L106 140V100M66 91Q71 69 91 63M116 99V115"/>';

  return '<path d="M82 68V79C82 92 62 93 62 116Q62 135 82 146H118Q138 135 138 116C138 93 118 92 118 79V68M68 100Q100 109 132 100M62 116Q100 127 138 116"/><ellipse cx="100" cy="68" rx="18" ry="5"/>';
}

export function demoIllustration(type: string, color: string, id: number) {
  const paper = jeton("--couleur-ffffff");

  const svg = `<svg id="objet-${id}" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
    <rect width="100%" height="100%" fill="${color}"/>
    <rect y="72%" width="100%" height="28%" fill="${paper}" opacity=".08"/>
    <svg viewBox="0 16 200 176">
    <ellipse cx="100" cy="153" rx="64" ry="3" fill="${jeton("--couleur-000000")}" opacity=".12"/>
    <g fill="${color}" stroke="${paper}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">${silhouette(type)}</g>
    </svg>
  </svg>`;

  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
