import "./site.css";
import { startPage } from "./page.ts";

startPage();
void import("./home/hero.tsx").then(({ mountHero }) => mountHero(document.getElementById("hero-chart")!));
