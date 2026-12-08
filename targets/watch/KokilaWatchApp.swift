import SwiftUI
import WatchKit

@main
struct KokilaWatchApp: App {
  @StateObject private var link = PhoneLink.shared

  var body: some Scene {
    WindowGroup {
      NavigationStack {
        Group {
          if let state = link.state {
            PlayerView(state: state)
          } else {
            IdleView()
          }
        }
      }
      .environmentObject(link)
    }
  }
}

private let accent = Color(red: 1, green: 0.231, blue: 0.42) // #FF3B6B

// MARK: Nothing playing

struct IdleView: View {
  var body: some View {
    VStack(spacing: 10) {
      Image(systemName: "music.note")
        .font(.system(size: 34, weight: .semibold))
        .foregroundStyle(accent)
      Text("Nothing playing")
        .font(.headline)
      Text("Play a song in KokilaMusic on your iPhone.")
        .font(.footnote)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
    }
    .padding(.horizontal, 8)
    .navigationTitle("Kokila")
  }
}

// MARK: Now playing

struct PlayerView: View {
  @EnvironmentObject private var link: PhoneLink
  let state: NowPlaying

  var body: some View {
    VStack(spacing: 6) {
      header
      progress
      Spacer(minLength: 2)
      controls
      if let notice = link.notice {
        Text(notice)
          .font(.caption2)
          .foregroundStyle(.secondary)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      }
    }
    .padding(.horizontal, 4)
    .containerBackground(for: .navigation) { backdrop }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button {
          WKInterfaceDevice.current().play(.click)
          link.send(.like)
        } label: {
          Image(systemName: state.liked ? "heart.fill" : "heart")
            .foregroundStyle(state.liked ? accent : .primary)
        }
        .accessibilityLabel(state.liked ? "Remove from Favorites" : "Add to Favorites")
      }
    }
  }

  /// Artwork, title and artist.
  private var header: some View {
    HStack(spacing: 8) {
      Group {
        if let art = link.artwork {
          Image(uiImage: art).resizable().scaledToFill()
        } else {
          ZStack {
            Color.white.opacity(0.12)
            Image(systemName: "music.note").foregroundStyle(.secondary)
          }
        }
      }
      .frame(width: 44, height: 44)
      .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))

      VStack(alignment: .leading, spacing: 1) {
        Text(state.title)
          .font(.system(.headline, design: .rounded))
          .lineLimit(2)
        Text(state.artist)
          .font(.footnote)
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
      Spacer(minLength: 0)
    }
    .accessibilityElement(children: .combine)
  }

  /// A thin bar that moves on its own once a second.
  private var progress: some View {
    TimelineView(.periodic(from: .now, by: 1)) { context in
      let elapsed = state.elapsed(at: context.date)
      let fraction = state.duration > 0 ? elapsed / state.duration : 0
      VStack(spacing: 2) {
        GeometryReader { geo in
          ZStack(alignment: .leading) {
            Capsule().fill(Color.white.opacity(0.2))
            Capsule().fill(Color.white).frame(width: max(3, geo.size.width * fraction))
          }
        }
        .frame(height: 3)
        HStack {
          Text(clock(elapsed))
          Spacer()
          Text(state.duration > 0 ? "-" + clock(state.duration - elapsed) : "")
        }
        .font(.system(size: 11, weight: .medium).monospacedDigit())
        .foregroundStyle(.secondary)
      }
    }
    .accessibilityHidden(true)
  }

  private var controls: some View {
    HStack(spacing: 0) {
      control("backward.fill", size: 20, label: "Previous") { link.send(.previous) }
      Spacer(minLength: 4)
      Button {
        WKInterfaceDevice.current().play(.click)
        link.send(.toggle)
      } label: {
        Image(systemName: state.playing ? "pause.fill" : "play.fill")
          .font(.system(size: 24, weight: .bold))
          .foregroundStyle(.black)
          .frame(width: 56, height: 56)
          .background(Circle().fill(Color.white))
      }
      .buttonStyle(.plain)
      .accessibilityLabel(state.playing ? "Pause" : "Play")
      Spacer(minLength: 4)
      control("forward.fill", size: 20, label: "Next") { link.send(.next) }
    }
  }

  private func control(_ symbol: String, size: CGFloat, label: String, action: @escaping () -> Void) -> some View {
    Button {
      WKInterfaceDevice.current().play(.click)
      action()
    } label: {
      Image(systemName: symbol)
        .font(.system(size: size, weight: .semibold))
        .frame(width: 44, height: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }

  /// The artwork, blurred and darkened, behind everything.
  private var backdrop: some View {
    ZStack {
      Color.black
      if let art = link.artwork {
        Image(uiImage: art)
          .resizable()
          .scaledToFill()
          .blur(radius: 18)
          .opacity(0.55)
      }
      LinearGradient(colors: [.black.opacity(0.2), .black.opacity(0.75)], startPoint: .top, endPoint: .bottom)
    }
    .ignoresSafeArea()
  }

  private func clock(_ seconds: Double) -> String {
    let s = max(0, Int(seconds.rounded()))
    return String(format: "%d:%02d", s / 60, s % 60)
  }
}
