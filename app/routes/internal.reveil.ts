/**
 * Réveil (Cyril, 14/12/2026) : une instance serveur qui n'a rien reçu depuis
 * quelques minutes s'arrête, et la visite suivante attend son redémarrage
 * (1,8 s, une visite sur huit du 11 au 14/12). La tâche planifiée de
 * vercel.json appelle cette adresse toutes les cinq minutes : une instance
 * reste prête, et le serveur repart seul dans les minutes qui suivent une
 * mise en ligne. Rien n'est lu ni écrit, la base n'est pas réveillée.
 */
export function loader() {
  return new Response("ok", { headers: { "Cache-Control": "no-store" } });
}
