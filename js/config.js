// Fill these in to switch the site from demo data to your real Supabase database.
// Supabase dashboard -> Project Settings -> API: copy "Project URL" and the "anon public" key.
// The anon key is meant to be public; the database rules in supabase/schema.sql protect the data.
// Leave both empty to run on demo data stored in the visitor's browser.
window.POLE_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  // Payment options shown to players on the live site. Add "kaspi" or "card" once real payments are connected.
  payments: ["venue"],
  // Optional 2GIS map key (https://platform.2gis.ru). Without it the map uses OpenStreetMap; routes still open in 2GIS.
  dgisKey: ""
};
