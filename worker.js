export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    const allowed = [
      "https://fixcorp-site.fixcorp982.workers.dev",
      "https://fixcorp.netlify.app"
    ];

    const headers = {
      "Content-Type": "application/json",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : "null"
    };

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers });

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    try {
      if (url.pathname === "/" && request.method === "GET") {
        return json({ message: "API FIXCORP active" });
      }

      if (url.pathname === "/api/reparations" && request.method === "POST") {
        const { nom, telephone, appareil, description } = await request.json();

        if (![nom, telephone, appareil, description].every(
          v => typeof v === "string" && v.trim()
        )) {
          return json({ error: "Tous les champs sont obligatoires." }, 400);
        }

        const client = await env.DB.prepare(
          "INSERT INTO Clients (Nom, Telephone) VALUES (?, ?)"
        ).bind(nom.trim(), telephone.trim()).run();

        const reference = "FIX-" + crypto.randomUUID()
          .slice(0, 8).toUpperCase();

        await env.DB.prepare(
          `INSERT INTO Reparations
          (Reference, Client_id, Appareil, Description, Statut)
          VALUES (?, ?, ?, ?, ?)`
        ).bind(
          reference,
          client.meta.last_row_id,
          appareil.trim(),
          description.trim(),
          "Demande reçue"
        ).run();

        return json({ success: true, reference }, 201);
      }

      if (url.pathname === "/api/suivi" && request.method === "GET") {
        const reference = url.searchParams.get("reference");
        const telephone = url.searchParams.get("telephone");

        if (!reference || !telephone) {
          return json({ error: "Référence et téléphone obligatoires." }, 400);
        }

        const result = await env.DB.prepare(
          `SELECT Reparations.Reference, Reparations.Appareil,
          Reparations.Description, Reparations.Statut,
          Reparations.Created_at
          FROM Reparations
          JOIN Clients ON Reparations.Client_id = Clients.id
          WHERE Reparations.Reference = ?
          AND Clients.Telephone = ?`
        ).bind(reference, telephone).first();

        return result
          ? json(result)
          : json({ error: "Demande introuvable." }, 404);
      }

      if (url.pathname.startsWith("/api/admin/reparations/") &&
          request.method === "PATCH") {
        if (!env.ADMIN_SECRET ||
            request.headers.get("Authorization") !==
            `Bearer ${env.ADMIN_SECRET}`) {
          return json({ error: "Accès refusé." }, 403);
        }

        const reference = url.pathname.split("/").pop();
        const { statut } = await request.json();
        const statuts = [
          "Demande reçue", "En attente", "En cours", "Terminée"
        ];

        if (!statuts.includes(statut)) {
          return json({ error: "Statut invalide." }, 400);
        }

        const result = await env.DB.prepare(
          "UPDATE Reparations SET Statut = ? WHERE Reference = ?"
        ).bind(statut, reference).run();

        return result.meta.changes
          ? json({ success: true })
          : json({ error: "Réparation introuvable." }, 404);
      }

      return json({ error: "Route introuvable." }, 404);
    } catch (error) {
      return json({ error: "Erreur interne du serveur." }, 500);
    }
  }
};
