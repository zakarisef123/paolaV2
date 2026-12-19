<?php
/**
 * Toute adresse que le thème ne sert pas lui-même (ancienne page ou ancien article WordPress, recherche…)
 * affiche la page 404 du site. Les pages du site sont servies plus tôt, par inc/router.php.
 */
defined( 'ABSPATH' ) || exit;

// Lien technique d'une page modifiable (?post_type=hm_page&p=…) : renvoi vers sa vraie adresse.
if ( is_singular( HM_CPT ) ) {
	$hm_path = (string) get_post_meta( get_queried_object_id(), '_hm_path', true );
	if ( '' !== $hm_path ) {
		wp_safe_redirect( home_url( $hm_path ), 301 );
		exit;
	}
}

hm_serve_404();
