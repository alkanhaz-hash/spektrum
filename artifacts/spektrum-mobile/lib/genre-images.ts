import type { ImageSourcePropType } from "react-native";

const GENRE_IMAGES: Record<string, ImageSourcePropType> = {
  Roman: require("../assets/genres/genre-roman.jpg"),
  Fantazi: require("../assets/genres/genre-fantazi.jpg"),
  "Bilim Kurgu": require("../assets/genres/genre-bilim-kurgu.jpg"),
  Romantik: require("../assets/genres/genre-romantik.jpg"),
  Gerilim: require("../assets/genres/genre-gerilim.jpg"),
  Korku: require("../assets/genres/genre-korku.jpg"),
  Gizem: require("../assets/genres/genre-gizem.jpg"),
  Macera: require("../assets/genres/genre-macera.jpg"),
  "Tarihî": require("../assets/genres/genre-tarihi.jpg"),
  Dram: require("../assets/genres/genre-dram.jpg"),
  Komedi: require("../assets/genres/genre-komedi.jpg"),
  Şiir: require("../assets/genres/genre-siir.jpg"),
  Polisiye: require("../assets/genres/genre-polisiye.jpg"),
  Spor: require("../assets/genres/genre-spor.jpg"),
  Fantastik: require("../assets/genres/genre-fantastik.jpg"),
  Gençlik: require("../assets/genres/genre-genclik.jpg"),
};

export function getGenreImage(genre: string): ImageSourcePropType {
  return GENRE_IMAGES[genre] ?? GENRE_IMAGES.Fantastik;
}
