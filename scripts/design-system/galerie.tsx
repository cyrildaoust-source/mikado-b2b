import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Gallery from "../../app/components/shadcn-gallery/Gallery";
import "../../app/styles/racine.css";

const selection = () => window.location.hash.slice(1) || "button";
function Catalogue() {
  const [current, setCurrent] = useState(selection);
  useEffect(() => {
    const update = () => setCurrent(selection());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return (
    <Gallery
      current={current}
      choose={(id) => {
        window.location.hash = id;
      }}
    />
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Catalogue />);
