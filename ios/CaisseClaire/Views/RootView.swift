import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        switch model.phase {
        case .loading:
            ProgressView().controlSize(.large)
        case .notConfigured:
            ContentUnavailableView { Label("Caisse Claire", systemImage: "wrench.and.screwdriver") } description: { Text(model.t("cfg_missing")) }
        case .signedOut:
            LoginView()
        case .pickStructure:
            StructuresView()
        case .ready:
            MainTabs()
        }
    }
}

// MARK: - sign in with an e-mail code (no password)

struct LoginView: View {
    @Environment(AppModel.self) private var model
    @State private var email = ""
    @State private var code = ""
    @State private var sent = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(spacing: 12) {
                    LogoMark()
                    VStack(alignment: .leading) {
                        Text("Caisse Claire").font(Theme.figure(28)).foregroundStyle(.white)
                        Text(model.t("tagline")).font(.subheadline).foregroundStyle(.white.opacity(0.9))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(24).background(Theme.red, in: RoundedRectangle(cornerRadius: 20))

                LanguagePicker()

                Text(model.t("login_t")).font(.title2.bold())
                Text(model.t(sent ? "code_sent" : "login_s", ["e": email])).foregroundStyle(.secondary)

                TextField(model.t("email"), text: $email)
                    .textContentType(.emailAddress).keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .padding(14).background(.background.secondary, in: RoundedRectangle(cornerRadius: 12))
                    .disabled(sent)

                if sent {
                    TextField(model.t("code"), text: $code)
                        .textContentType(.oneTimeCode).keyboardType(.numberPad)
                        .font(.title2.monospacedDigit())
                        .padding(14).background(.background.secondary, in: RoundedRectangle(cornerRadius: 12))
                }
                if let error { Text(error).foregroundStyle(Theme.red).font(.callout) }

                Button {
                    Task { await go() }
                } label: {
                    Text(model.t(sent ? "verify" : "send_code")).frame(maxWidth: .infinity).padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent).controlSize(.large).disabled(busy)

                if sent {
                    Button(model.t("resend")) { sent = false; code = ""; error = nil }.frame(maxWidth: .infinity)
                }
            }
            .padding(20)
        }
    }

    private func go() async {
        error = nil; busy = true; defer { busy = false }
        if !sent {
            guard email.contains("@"), email.contains(".") else { error = model.t("err_email"); return }
            do { try await model.sendCode(to: email); sent = true } catch { self.error = model.t("err_save") }
        } else {
            do { try await model.verify(address: email, code: code) } catch { self.error = model.t("err_login") }
        }
    }
}

struct LanguagePicker: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Picker(model.t("f_lang"), selection: Binding(get: { model.l.lang }, set: { v in Task { await model.setLanguage(v) } })) {
            ForEach(L10n.languages, id: \.code) { Text($0.name).tag($0.code) }
        }
        .pickerStyle(.segmented)
    }
}

// MARK: - choose or create a structure

struct StructuresView: View {
    @Environment(AppModel.self) private var model
    @State private var name = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                if model.structures.isEmpty {
                    Section { Text(model.t("st_none")); Text(model.t("st_wait")).foregroundStyle(.secondary) }
                } else {
                    Section {
                        ForEach(model.structures) { s in
                            Button { Task { await model.select(s) } } label: {
                                HStack {
                                    Text(s.name).foregroundStyle(.primary)
                                    Spacer()
                                    if let r = model.roles[s.id] { Tag(text: model.t("role_" + r.rawValue)) }
                                }
                            }
                        }
                    }
                }
                Section(model.t("st_create")) {
                    TextField(model.t("st_name_ph"), text: $name)
                    Button(model.t("st_create")) {
                        Task {
                            busy = true; defer { busy = false }
                            do { try await model.createStructure(named: name) } catch { self.error = model.message(for: error) }
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                    if let error { Text(error).foregroundStyle(Theme.red) }
                }
                Section { Button(model.t("signout"), role: .destructive) { Task { await model.signOut() } } }
            }
            .navigationTitle(model.t("st_t"))
            .refreshable { await model.loadStructures() }
        }
    }
}

// MARK: - main tabs

struct MainTabs: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var m = model
        TabView(selection: $m.tab) {
            OverviewView().tabItem { Label(model.t("tab_overview"), systemImage: "eurosign.circle") }.tag(AppTab.overview)
            ReceiptsView().tabItem { Label(model.t("tab_receipts"), systemImage: "doc.text.viewfinder") }.tag(AppTab.receipts)
            LedgerView().tabItem { Label(model.t("tab_ledger"), systemImage: "book.closed") }.tag(AppTab.ledger)
            TeamView().tabItem { Label(model.t("tab_team"), systemImage: "person.2") }.tag(AppTab.team)
            ClaraView().tabItem { Label("Clara", systemImage: "bubble.left.and.bubble.right") }.tag(AppTab.clara)
        }
        .sheet(item: $m.sheet) { sheet in
            SheetRouter(sheet: sheet).environment(model)
        }
        .fullScreenCover(isPresented: $m.showScanner) {
            DocumentScanner { images in
                model.showScanner = false
                Task { await model.handleScanned(images) }
            }
            .ignoresSafeArea()
        }
        .overlay(alignment: .top) {
            if let b = model.banner {
                Text(b).font(.callout).padding(12).frame(maxWidth: .infinity)
                    .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 12)).padding()
                    .onTapGesture { model.banner = nil }
                    .task { try? await Task.sleep(for: .seconds(4)); model.banner = nil }
            }
        }
    }
}

struct SheetRouter: View {
    let sheet: Sheet
    var body: some View {
        switch sheet {
        case .topup: TopUpForm()
        case .advance: AdvanceForm()
        case .count: CountForm()
        case .settings: SettingsView()
        case .settle(let x, let r): SettleForm(entry: x, preset: r)
        case .reimburse(let r): ReimburseForm(preset: r)
        case .entry(let x): EntryDetailView(entry: x)
        case .receipt(let r): ReceiptDetailView(receipt: r)
        case .scanResult(let r, let img): ScanResultView(receipt: r, image: img)
        }
    }
}

/// Opens the document camera, or the photo library on devices without it (simulator).
struct ScanButton: View {
    @Environment(AppModel.self) private var model
    var big = false
    var body: some View {
        Button {
            if DocumentScanner.isAvailable { model.showScanner = true } else { model.tab = .receipts; model.banner = model.t("pick_photo") }
        } label: {
            Label(model.t("a_scan"), systemImage: "camera.viewfinder")
                .font(big ? .title3.bold() : .headline)
                .frame(maxWidth: .infinity).padding(.vertical, big ? 14 : 8)
        }
        .buttonStyle(.borderedProminent).tint(Theme.coin).foregroundStyle(Color(red: 0.23, green: 0.15, blue: 0))
    }
}
