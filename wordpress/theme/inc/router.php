<?php
/**
 * Aiguillage : chaque adresse du site est servie par le thème, avant que WordPress ne cherche une page
 * ou un article. Les adresses de WordPress lui-même (wp-admin, wp-json, connexion, flux…) ne sont pas touchées.
 */
defined( 'ABSPATH' ) || exit;

/** Carte du site : pages, redirections, fichiers à la racine (générée par build_theme.py). */
function hm_map() {
	static $map = null;
	if ( null === $map ) {
		$map = require HM_THEME_DIR . '/site/map.php';
	}
	return $map;
}

/** Une page générée : enveloppe (en-tête, menu, pied de page, SEO), contenu (<main>) et données FAQ. */
function hm_page_data( $id ) {
	if ( ! preg_match( '/^[a-z0-9-]+$/', (string) $id ) ) {
		return null;
	}
	$file = HM_THEME_DIR . '/site/pages/' . $id . '.php';
	return is_file( $file ) ? require $file : null;
}

/** Adresse du dossier assets du thème (images, styles, scripts, polices). */
function hm_assets_url() {
	return get_template_directory_uri() . '/assets';
}

/** Adresse du site WordPress, sans barre finale. */
function hm_home() {
	return untrailingslashit( home_url() );
}

/** Serveur Netlify qui répond aux créneaux d'appel découverte et à la page « Mon rendez-vous ». */
function hm_api() {
	$api = trim( (string) get_option( 'hm_api_base', '' ) );
	if ( '' === $api ) {
		$map = hm_map();
		$api = $map['api'];
	}
	return untrailingslashit( esc_url_raw( $api, array( 'https', 'http' ) ) );
}

/** Remplace les repères par les adresses de ce WordPress. */
function hm_fill( $html ) {
	return strtr( (string) $html, array(
		'%%HM_ASSETS%%' => hm_assets_url(),
		'%%HM_HOME%%'   => hm_home(),
		'%%HM_API%%'    => esc_attr( hm_api() ),
	) );
}

/** Chemin demandé, relatif au site (« / », « /coaching-sommeil/ »…). */
function hm_request_path() {
	$uri  = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_unslash( $_SERVER['REQUEST_URI'] ) : '/'; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
	$path = (string) wp_parse_url( 'http://x/' . ltrim( $uri, '/' ), PHP_URL_PATH );
	$base = rtrim( (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH ), '/' );
	if ( '' !== $base ) {
		if ( $path === $base ) {
			$path = '/';
		} elseif ( 0 === strpos( $path, $base . '/' ) ) {
			$path = substr( $path, strlen( $base ) );
		}
	}
	$path = rawurldecode( $path );
	return '' === $path ? '/' : $path;
}

/** Demandes laissées à WordPress : administration, API, tâches, aperçus et adresses techniques. */
function hm_skip_request() {
	if ( is_admin() || wp_doing_ajax() || wp_doing_cron() || ( defined( 'XMLRPC_REQUEST' ) && XMLRPC_REQUEST ) ) {
		return true;
	}
	$keys = array( 'p', 'page_id', 'preview', 'preview_id', 'preview_nonce', 'rest_route', 's', 'feed', 'customize_changeset_uuid',
		'customize_theme', 'wp_customize', 'attachment_id', 'post_type', 'doing_wp_cron', 'sitemap', 'sitemap-stylesheet' );
	foreach ( $keys as $key ) {
		if ( isset( $_GET[ $key ] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			return true;
		}
	}
	return false;
}

add_action( 'parse_request', 'hm_route', 0 );

/** Sert la page, le fichier ou la redirection qui correspond à l'adresse demandée. */
function hm_route() {
	if ( isset( $_GET['hm_preview'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- nonce vérifié dans hm_serve_preview()
		hm_serve_preview();
	}
	if ( hm_skip_request() ) {
		return;
	}
	$map  = hm_map();
	$path = hm_request_path();
	$qs   = isset( $_SERVER['QUERY_STRING'] ) ? (string) wp_unslash( $_SERVER['QUERY_STRING'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized

	if ( isset( $map['files'][ $path ] ) ) {
		hm_serve_file( $map['files'][ $path ] );
	}
	if ( '/sitemap_index.xml' === $path || '/wp-sitemap.xml' === $path ) {
		hm_redirect( '/sitemap.xml' ); // ancien plan du site (extension SEO ou WordPress) : le plan du site actuel
	}
	if ( isset( $map['pages'][ $path ] ) ) {
		hm_serve_page( $path );
	}
	if ( '/index.html' === substr( $path, -11 ) && isset( $map['pages'][ substr( $path, 0, -10 ) ] ) ) {
		hm_redirect( substr( $path, 0, -10 ), $qs );
	}
	if ( isset( $map['redirects'][ $path ] ) ) {
		hm_redirect( $map['redirects'][ $path ], $qs );
	}
	if ( '/' !== substr( $path, -1 ) ) {
		$slash = $path . '/';
		if ( isset( $map['redirects'][ $slash ] ) ) {
			hm_redirect( $map['redirects'][ $slash ], $qs ); // ancienne adresse sans barre finale : directement vers la nouvelle page
		}
		if ( isset( $map['pages'][ $slash ] ) ) {
			hm_redirect( $slash, $qs );
		}
	}
}

/** Redirection permanente (anciennes adresses, barre finale), en gardant les paramètres de l'adresse. */
function hm_redirect( $target, $qs = '' ) {
	$frag = '';
	$hash = strpos( $target, '#' );
	if ( false !== $hash ) {
		$frag   = substr( $target, $hash );
		$target = substr( $target, 0, $hash );
	}
	wp_redirect( home_url( $target ) . ( '' !== $qs ? '?' . $qs : '' ) . $frag, 301, 'HOMEOMED' ); // phpcs:ignore WordPress.Security.SafeRedirect.wp_redirect_wp_redirect -- adresse du site
	exit;
}

/** Une page du site : version du thème, ou version modifiée dans WordPress (pages modifiables). */
function hm_serve_page( $path ) {
	$map  = hm_map();
	$info = $map['pages'][ $path ];
	$data = hm_page_data( $info['id'] );
	if ( ! $data ) {
		return;
	}
	$main = $data['main'];
	$faq  = $data['faq'];
	$post = hm_editable_post( $path );
	if ( $post ) {
		$main = hm_post_html( $post );
		if ( '' !== $faq ) {
			$faq = hm_faq_ld( hm_fill( $main ) );
		}
	}
	hm_send( $data['shell'], $main, $faq, 200, $info['headers'] );
}

/** Page 404 du site (adresse inconnue). */
function hm_serve_404() {
	$map = hm_map();
	if ( isset( $map['pages']['__404'] ) ) {
		$data = hm_page_data( $map['pages']['__404']['id'] );
		if ( $data ) {
			hm_send( $data['shell'], $data['main'], '', 404, array( 'X-Robots-Tag' => 'noindex' ) );
		}
	}
	status_header( 404 );
	echo 'Page introuvable.';
	exit;
}

/** Assemble et envoie la page complète. */
function hm_send( $shell, $main, $faq, $status, $headers = array() ) {
	$main = str_replace( "\n<!--hm-->\n", "\n", $main );
	$html = hm_fill( strtr( $shell, array( '%%HM_MAIN%%' => $main, '%%HM_FAQ_LD%%' => $faq ) ) );
	status_header( $status );
	header( 'Content-Type: text/html; charset=UTF-8' );
	header( 'X-Content-Type-Options: nosniff' );
	foreach ( $headers as $name => $value ) {
		header( $name . ': ' . $value );
	}
	echo $html; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- page complète générée par le thème
	exit;
}

/** robots.txt, sitemap.xml, llms.txt, llms-full.txt, favicon.ico. */
function hm_serve_file( $file ) {
	status_header( 200 );
	header( 'Content-Type: ' . $file['type'] );
	foreach ( $file['headers'] as $name => $value ) {
		header( $name . ': ' . $value );
	}
	if ( ! empty( $file['binary'] ) ) {
		$path = HM_THEME_DIR . '/' . $file['file'];
		header( 'Content-Length: ' . filesize( $path ) );
		readfile( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_readfile
		exit;
	}
	$body = require HM_THEME_DIR . '/site/files/' . $file['file'];
	echo strtr( $body, array( '%%HM_HOME%%' => hm_home() ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- fichier texte du site
	exit;
}

// Flux RSS de l'ancien site (articles Divi, plus affichés) : page introuvable.
foreach ( array( 'do_feed', 'do_feed_rdf', 'do_feed_rss', 'do_feed_rss2', 'do_feed_atom', 'do_feed_rss2_comments', 'do_feed_atom_comments' ) as $hm_feed ) {
	add_action( $hm_feed, 'hm_serve_404', 1, 0 );
}
unset( $hm_feed );
