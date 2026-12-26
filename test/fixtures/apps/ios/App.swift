// The smallest app that shows the same screen as app.html. fernway://drift opens it with another button color.
import SwiftUI

@main struct Fernway: App {
  @State var drift = false
  var body: some Scene {
    WindowGroup {
      VStack(alignment: .leading, spacing: 32) {
        Text("Welcome back").font(.system(size: 30, weight: .bold))
        Text("Saved trails").font(.system(size: 20))
        Text("Log in").font(.system(size: 20, weight: .semibold)).foregroundColor(.white)
          .frame(maxWidth: .infinity).padding(18)
          .background(drift ? Color(.sRGB, red: 26 / 255, green: 79 / 255, blue: 160 / 255) : Color(.sRGB, red: 31 / 255, green: 111 / 255, blue: 67 / 255))
      }
      .foregroundColor(Color(.sRGB, red: 27 / 255, green: 29 / 255, blue: 34 / 255))
      .padding(24).frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.white)
      .onOpenURL { drift = $0.host == "drift" }
    }
  }
}
