if (window.self === window.top) {
  const existingBack = document.querySelector(
    "a.arcade-return, a.arcade-back, a[href='/#games'], body > header a[href='../']"
  );
  const existingFullscreen = document.querySelector("button#fullscreen");
  const backHeader = existingBack?.closest("header");
  const header = backHeader ?? document.querySelector(
    "body > .player-header, body > .bar, body > .arcade-nav"
  ) ?? document.createElement("header");

  header.classList.add("arcade-game-controls");
  if (!header.isConnected) {
    header.classList.add("arcade-game-controls--standalone");
    document.body.prepend(header);
  }

  const back = existingBack ?? document.createElement("a");
  back.classList.add("arcade-game-back");
  const classic = /\/oss\/90s-games\/|\/launch\/(cupcakes|tower-blocks|solitaire)\.html/.test(location.pathname);
  back.href = classic ? "/assets/arcade/casino/#classics" : "/#games";
  back.textContent = classic ? "← Casino classics" : "← AG Arcade";
  header.prepend(back);

  const fullscreen = existingFullscreen ?? document.createElement("button");
  fullscreen.type = "button";
  fullscreen.classList.add("arcade-game-fullscreen");
  fullscreen.textContent = "Fullscreen";
  header.append(fullscreen);
  import("./menu.js");

  document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement ? "Exit fullscreen" : "Fullscreen";
  });
  document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement ? "Exit fullscreen" : "Fullscreen";
  });
  if (!existingFullscreen) {
    fullscreen.addEventListener("click", async () => {
      const target = document.querySelector("iframe.player-frame") ?? document.documentElement;
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else {
          await target.requestFullscreen();
        }
      } catch {
        fullscreen.textContent = "Fullscreen unavailable";
      }
    });
  }
}
