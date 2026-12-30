// Before the first paint: which layout this browser gets. A file, because the security policy allows no inline scripts.
document.documentElement.classList.add("js");
if (document.createElement("canvas").getContext("webgl2"))
  document.documentElement.classList.add("js3d");
