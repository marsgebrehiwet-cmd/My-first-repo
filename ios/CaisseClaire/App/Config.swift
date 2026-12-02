import Foundation

/// Fill these two values from Supabase: Project Settings → API.
/// The anon key is designed to sit in apps: row-level security on the server decides what each person can see.
/// Never put the Anthropic key or the service_role key here — they live only on the server.
enum Config {
    static let supabaseURL = "https://YOUR-PROJECT.supabase.co"
    static let supabaseAnonKey = "YOUR-ANON-KEY"

    static var isConfigured: Bool {
        !supabaseURL.contains("YOUR-PROJECT") && !supabaseAnonKey.contains("YOUR-ANON")
    }
}
