import flyEyeMacroImg from '../assets/images/cinema_fly_eye_macro_1797574580926.jpg';
import connectomeBrainImg from '../assets/images/cinema_drosophila_connectome_1797574582818.jpg';
import marsRoverHeroImg from '../assets/images/cinema_mars_rover_hero_1797574581378.jpg';
import roverDustStormImg from '../assets/images/cinema_rover_dust_storm_1797574584161.jpg';
import roverHorizonFinaleImg from '../assets/images/cinema_rover_horizon_finale_1797574582563.jpg';

export interface CinemaPlateSet {
  flyEyeMacro: HTMLImageElement;
  connectomeBrain: HTMLImageElement;
  marsRoverHero: HTMLImageElement;
  roverDustStorm: HTMLImageElement;
  roverHorizonFinale: HTMLImageElement;
}

export const CINEMA_PLATE_SRCS = {
  flyEyeMacro: flyEyeMacroImg,
  connectomeBrain: connectomeBrainImg,
  marsRoverHero: marsRoverHeroImg,
  roverDustStorm: roverDustStormImg,
  roverHorizonFinale: roverHorizonFinaleImg,
} as const;

export function preloadCinemaPlates(): CinemaPlateSet {
  const load = (src: string): HTMLImageElement => {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    return img;
  };
  return {
    flyEyeMacro: load(flyEyeMacroImg),
    connectomeBrain: load(connectomeBrainImg),
    marsRoverHero: load(marsRoverHeroImg),
    roverDustStorm: load(roverDustStormImg),
    roverHorizonFinale: load(roverHorizonFinaleImg),
  };
}
