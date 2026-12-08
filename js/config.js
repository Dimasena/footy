// Fill these in to switch the site from demo data to your real Supabase database.
// Supabase dashboard -> Project Settings -> API: copy "Project URL" and the "anon public" key.
// The anon key is meant to be public; the database rules in supabase/schema.sql protect the data.
// Leave both empty to run on demo data stored in the visitor's browser.
window.POLE_CONFIG = {
  supabaseUrl: "https://wypaqyquxmbntsnpcmjw.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind5cGFxeXF1eG1ibnRzbnBjbWp3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3Mjg3MzEsImV4cCI6MjExMjMwNDczMX0.H91zSwwnQjAGn2XLXuz1jdZrwK1IIUZH9kFxLxFzabE",
  // Payment options shown to players on the live site. Add "kaspi" or "card" once real payments are connected.
  payments: ["venue"],
  // Optional 2GIS map key (https://platform.2gis.ru). Without it the map uses OpenStreetMap; routes still open in 2GIS.
  dgisKey: "",
  // Telegram bot username (without @) and channel for game posts, e.g. "FootyAlmatyBot", "footy_almaty". Empty = hidden.
  telegramBot: "",
  telegramChannel: ""
};
