import celular from "@/assets/lp/hero-celular.avif";
import media from "@/assets/lp/hero-1200.avif";
import grande from "@/assets/lp/hero-1672.avif";
import semAvif from "@/assets/lp/hero-1200.jpg";

/**
 * Foto principal da página inicial, pronta em cada tamanho (`npm run imagens`) e servida como arquivo
 * estático: com o next/image, cada visitante novo esperava segundos até a foto ser convertida. No celular
 * vai um recorte em pé, mais leve e mais nítido. Até ela chegar, aparece a mesma cena bem borrada.
 */
export function HeroPhoto() {
  return (
    <picture>
      <source media="(max-width: 640px)" type="image/avif" srcSet={celular.src} />
      <source type="image/avif" srcSet={`${media.src} ${media.width}w, ${grande.src} ${grande.width}w`} sizes="100vw" />
      <img
        src={semAvif.src}
        alt=""
        fetchPriority="high"
        className="absolute inset-0 -z-20 size-full bg-cover object-cover object-[62%_50%] sm:object-[70%_50%]"
        style={{ backgroundImage: `url("${semAvif.blurDataURL}")`, backgroundPosition: "70% 50%" }}
      />
    </picture>
  );
}
