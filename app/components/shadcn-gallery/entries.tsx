import {
  AppWindow,
  Bell,
  BookOpen,
  CheckSquare,
  ChevronsUpDown,
  CircleDot,
  Columns2,
  Ellipsis,
  GalleryHorizontal,
  Info,
  Keyboard,
  ListCollapse,
  ListFilter,
  MessageSquare,
  Minus,
  MousePointer2,
  PanelRight,
  PanelTop,
  Pilcrow,
  RectangleEllipsis,
  ScanLine,
  Search,
  SquareMousePointer,
  Table2,
  Tag,
  TextCursorInput,
  ToggleLeft,
  TriangleAlert,
  Type,
  WrapText,
  type LucideIcon,
} from "lucide-react";
import { Badges, Buttons, ToggleGroups, Toggles } from "./actions";
import {
  Resizables,
  ScrollAreas,
  Separators,
  Skeletons,
  Tables,
} from "./content";
import {
  Checkboxes,
  Inputs,
  Labels,
  Radios,
  VariantRadios,
  Selects,
  Switches,
  Textareas,
} from "./forms";
import {
  Accordions,
  Collapsibles,
  Commands,
  Keys,
  Paginations,
  TabSets,
} from "./navigation";
import {
  Alerts,
  Dialogs,
  Menus,
  Notifications,
  Popovers,
  Sheets,
  Tooltips,
} from "./overlays";

export const sections = [
  "Actions",
  "Formulaires",
  "Navigation",
  "Fenêtres",
  "Affichage",
] as const;

export type Entry = {
  id: string;
  section: (typeof sections)[number];
  keywords: string;
  Icon: LucideIcon;
  Demo: () => React.JSX.Element;
};

export const entries: Entry[] = [
  {
    id: "button",
    section: "Actions",
    keywords: "bouton action chargement",
    Icon: MousePointer2,
    Demo: Buttons,
  },
  {
    id: "badge",
    section: "Actions",
    keywords: "statut pastille étiquette",
    Icon: Tag,
    Demo: Badges,
  },
  {
    id: "toggle",
    section: "Actions",
    keywords: "choix bascule",
    Icon: SquareMousePointer,
    Demo: Toggles,
  },
  {
    id: "toggle-group",
    section: "Actions",
    keywords: "choix groupe multiple",
    Icon: GalleryHorizontal,
    Demo: ToggleGroups,
  },
  {
    id: "input",
    section: "Formulaires",
    keywords: "champ saisie fichier date recherche",
    Icon: TextCursorInput,
    Demo: Inputs,
  },
  {
    id: "textarea",
    section: "Formulaires",
    keywords: "texte zone multiligne",
    Icon: WrapText,
    Demo: Textareas,
  },
  {
    id: "label",
    section: "Formulaires",
    keywords: "libellé nom",
    Icon: Type,
    Demo: Labels,
  },
  {
    id: "checkbox",
    section: "Formulaires",
    keywords: "case cochée cocher indéterminé",
    Icon: CheckSquare,
    Demo: Checkboxes,
  },
  {
    id: "radio-group",
    section: "Formulaires",
    keywords: "option choix unique",
    Icon: CircleDot,
    Demo: Radios,
  },
  {
    id: "variant-radio-group",
    section: "Formulaires",
    keywords: "variantes devis proposition client finition",
    Icon: CircleDot,
    Demo: VariantRadios,
  },
  {
    id: "switch",
    section: "Formulaires",
    keywords: "interrupteur bascule",
    Icon: ToggleLeft,
    Demo: Switches,
  },
  {
    id: "select",
    section: "Formulaires",
    keywords: "liste déroulante sélection",
    Icon: ChevronsUpDown,
    Demo: () => <Selects />,
  },
  {
    id: "native-select",
    section: "Formulaires",
    keywords: "liste déroulante native sélection",
    Icon: ListFilter,
    Demo: () => <Selects native />,
  },
  {
    id: "tabs",
    section: "Navigation",
    keywords: "onglets",
    Icon: PanelTop,
    Demo: TabSets,
  },
  {
    id: "dropdown-menu",
    section: "Navigation",
    keywords: "menu déroulant autres actions",
    Icon: Ellipsis,
    Demo: Menus,
  },
  {
    id: "command",
    section: "Navigation",
    keywords: "palette recherche commande cmdk ⌘k ctrl k",
    Icon: Search,
    Demo: Commands,
  },
  {
    id: "accordion",
    section: "Navigation",
    keywords: "accordéon repliable",
    Icon: ListCollapse,
    Demo: Accordions,
  },
  {
    id: "collapsible",
    section: "Navigation",
    keywords: "plier déplier voir plus",
    Icon: BookOpen,
    Demo: Collapsibles,
  },
  {
    id: "pagination",
    section: "Navigation",
    keywords: "pages suivante précédent",
    Icon: RectangleEllipsis,
    Demo: Paginations,
  },
  {
    id: "dialog",
    section: "Fenêtres",
    keywords: "modale dialogue",
    Icon: AppWindow,
    Demo: Dialogs,
  },
  {
    id: "alert-dialog",
    section: "Fenêtres",
    keywords: "modale alerte confirmation danger",
    Icon: TriangleAlert,
    Demo: Alerts,
  },
  {
    id: "sheet",
    section: "Fenêtres",
    keywords: "panneau tiroir latéral",
    Icon: PanelRight,
    Demo: Sheets,
  },
  {
    id: "popover",
    section: "Fenêtres",
    keywords: "bulle menu contextuel",
    Icon: MessageSquare,
    Demo: Popovers,
  },
  {
    id: "tooltip",
    section: "Fenêtres",
    keywords: "infobulle aide survol",
    Icon: Info,
    Demo: Tooltips,
  },
  {
    id: "sonner",
    section: "Fenêtres",
    keywords: "notification toast annuler succès erreur",
    Icon: Bell,
    Demo: Notifications,
  },
  {
    id: "table",
    section: "Affichage",
    keywords: "tableau lignes colonnes",
    Icon: Table2,
    Demo: Tables,
  },
  {
    id: "kbd",
    section: "Affichage",
    keywords: "clavier raccourci touche",
    Icon: Keyboard,
    Demo: Keys,
  },
  {
    id: "separator",
    section: "Affichage",
    keywords: "séparateur trait",
    Icon: Minus,
    Demo: Separators,
  },
  {
    id: "skeleton",
    section: "Affichage",
    keywords: "squelette chargement",
    Icon: ScanLine,
    Demo: Skeletons,
  },
  {
    id: "scroll-area",
    section: "Affichage",
    keywords: "défilement zone",
    Icon: Pilcrow,
    Demo: ScrollAreas,
  },
  {
    id: "resizable",
    section: "Affichage",
    keywords: "panneaux redimensionnables",
    Icon: Columns2,
    Demo: Resizables,
  },
];

export const title = (id: string) =>
  id
    .split("-")
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
const simplify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[-_ ]/g, "");

export function filterEntries(query: string) {
  const words = query.trim().split(/\s+/).map(simplify);
  return entries.filter(({ id, keywords, section }) => {
    const term = simplify([id, keywords, section].join(" "));
    return words.every((word) => term.includes(word));
  });
}
