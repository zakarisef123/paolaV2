<?php
/**
 * Thème HOMEOMED : le site de Paola Orlando sur WordPress, identique à la version Netlify.
 *
 * - inc/router.php   : sert les pages du site (site/pages/), les redirections et les fichiers à la racine.
 * - inc/editable.php : pages modifiables dans WordPress (menu « Pages HOMEOMED »), à activer quand on veut.
 * - inc/admin.php    : écran « Réglages » et messages dans l'administration.
 *
 * Généré par wordpress/build_theme.py (version {{VERSION}}).
 */
defined( 'ABSPATH' ) || exit;

define( 'HM_THEME_DIR', __DIR__ );
define( 'HM_CPT', 'hm_page' );

require_once HM_THEME_DIR . '/inc/router.php';
require_once HM_THEME_DIR . '/inc/editable.php';
if ( is_admin() ) {
	require_once HM_THEME_DIR . '/inc/admin.php';
}

// Plans de site de WordPress : remplacés par le sitemap.xml du site (servi par le thème).
add_filter( 'wp_sitemaps_enabled', '__return_false' );

// Message de bienvenue dans l'administration après l'activation du thème (enregistré ici et non dans
// inc/admin.php : la première demande après l'activation n'est pas toujours une page de l'administration).
add_action( 'after_switch_theme', function () {
	update_option( 'hm_welcome', '1' );
} );
