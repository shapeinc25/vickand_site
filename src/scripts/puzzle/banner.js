// The picture that goes out with a shared result.
import logo from "../../assets/logos/mark-light.webp";
import { petals } from "./geometry.js";

const load = (src) =>
  new Promise((done) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => done(null);
    image.src = src;
  });

export async function banner({ title, moves, time, rank, address, won, path }) {
  const css = getComputedStyle(document.documentElement);
  const value = (name) => css.getPropertyValue(name).trim();
  const display = value("--font-display");
  const body = value("--font-body");
  const [image] = await Promise.all([
    load(logo),
    document.fonts.load(`400 40px ${display}`, title + moves + time),
    document.fonts.load(`400 32px ${body}`, rank + address),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const c = canvas.getContext("2d");
  const ink = value("--text-primary");
  c.fillStyle = value("--surface-default");
  c.fillRect(0, 0, 1200, 630);
  const write = (text, size, family, y, colour, x = 72, room = 490) => {
    c.font = `400 ${size}px ${family}`;
    const fit = Math.min(1, room / c.measureText(text).width);
    if (fit < 1) c.font = `400 ${Math.floor(size * fit)}px ${family}`;
    c.fillStyle = colour;
    c.fillText(text, x, y);
  };
  if (image) c.drawImage(image, 68, 56, 80, 80);
  write(address, 28, body, 105, value("--text-secondary"), 168, 400);
  write(title, 46, display, 292, ink);
  write(moves, 104, display, 402, ink);
  write(time, 104, display, 506, ink);
  write(rank, 34, body, 566, ink);

  c.translate(880, 315);
  c.scale(1.29, 1.29);
  c.strokeStyle = ink;
  c.lineWidth = 3.2;
  c.beginPath();
  c.arc(0, 0, 213, 0, 2 * Math.PI);
  c.stroke();
  c.lineWidth = 0.9;
  c.globalAlpha = 0.36;
  petals.forEach((_, i) => c.stroke(new Path2D(path(i))));
  c.globalAlpha = 1;
  const wheel = ["--orange-500", "--yellow-500", "--green-500", "--blue-500", "--accent-hover", "--purple-500"];
  won.forEach((petal, i) => {
    c.fillStyle = value(wheel[i]);
    c.fill(new Path2D(path(petal)));
    c.stroke(new Path2D(path(petal)));
  });
  const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
  return blob && new File([blob], "impossible-puzzle.png", { type: "image/png" });
}
