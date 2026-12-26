package dev.screentwin.fernway;

import android.app.Activity;
import android.content.res.Configuration;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The smallest app that shows the same screen as app.html. fernway://drift opens it with another button color. */
public class Main extends Activity {
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    boolean drift = getIntent().getData() != null && "drift".equals(getIntent().getData().getHost());
    boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    int ink = dark ? 0xfff0f0f0 : 0xff1b1d22;
    LinearLayout page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    page.setGravity(Gravity.CENTER_VERTICAL);
    page.setPadding(60, 60, 60, 60);
    page.setBackgroundColor(dark ? 0xff101418 : 0xffffffff);
    page.addView(label("Welcome back", 30, ink));
    page.addView(label("Saved trails", 20, ink));
    TextView button = label("Log in", 20, 0xffffffff);
    button.setGravity(Gravity.CENTER);
    button.setBackgroundColor(drift ? 0xff1a4fa0 : 0xff1f6f43);
    page.addView(button);
    setContentView(page);
  }

  private TextView label(String text, int size, int color) {
    TextView view = new TextView(this);
    view.setText(text);
    view.setTextSize(size);
    view.setTextColor(color);
    view.setPadding(30, 40, 30, 40);
    return view;
  }
}
