import "./phone.js";
import "./waitlist.js";
import "./game.js";

// The 3D comes last and is not needed for anything: without it the page is a page.
if (document.documentElement.classList.contains("js3d"))
  import("./scene.js").catch((error) => {
    document.documentElement.classList.remove("js3d");
    console.error(error);
  });
