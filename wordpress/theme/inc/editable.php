<?php
/**
 * Pages modifiables (à activer quand on veut : Pages HOMEOMED › Réglages › « Importer les pages »).
 *
 * Chaque page du site devient une « Page HOMEOMED » dans WordPress : une section = un bloc « HTML personnalisé ».
 * Une page importée et publiée remplace la version du thème tant que « Afficher les pages modifiées » est coché.
 * L'en-tête, le menu, le pied de page et les balises SEO restent ceux du thème ; les données FAQ pour Google
 * sont recalculées à partir du texte modifié.
 *
 * Dans la base, les adresses des images du thème sont gardées sous forme de repères (%%HM_ASSETS%%) :
 * l'éditeur affiche les vraies adresses, et le site continue de fonctionner si le domaine change.
 */
defined( 'ABSPATH' ) || exit;

add_action( 'init', 'hm_register_cpt' );

function hm_register_cpt() {
	register_post_type( HM_CPT, array(
		'labels'              => array(
			'name'               => 'Pages du site HOMEOMED',
			'singular_name'      => 'Page du site',
			'menu_name'          => 'Pages HOMEOMED',
			'all_items'          => 'Toutes les pages',
			'edit_item'          => 'Modifier la page',
			'view_item'          => 'Voir la page',
			'view_items'         => 'Voir les pages',
			'search_items'       => 'Rechercher une page',
			'not_found'          => 'Aucune page pour l’instant : Pages HOMEOMED › Réglages › « Importer les pages ».',
			'not_found_in_trash' => 'La corbeille est vide.',
			'item_updated'       => 'Page mise à jour.',
			'item_published'     => 'Page publiée.',
			'item_reverted_to_draft' => 'Page repassée en brouillon : la version du thème est affichée à la place.',
		),
		'description'         => 'Pages du site HOMEOMED modifiables dans WordPress.',
		'public'              => false,
		'publicly_queryable'  => true, // aperçu et lien « Voir la page » dans l'éditeur
		'exclude_from_search' => true,
		'show_ui'             => true,
		'show_in_menu'        => true,
		'show_in_admin_bar'   => false,
		'show_in_nav_menus'   => false,
		'show_in_rest'        => true,
		'rest_base'           => 'hm-pages',
		'menu_position'       => 21,
		'menu_icon'           => 'dashicons-admin-site-alt3',
		'hierarchical'        => false,
		'supports'            => array( 'title', 'editor', 'revisions' ),
		'capability_type'     => 'page',
		'capabilities'        => array( 'create_posts' => 'do_not_allow' ), // les pages viennent de l'import, jamais créées à la main
		'map_meta_cap'        => true,
		'rewrite'             => false,
		'query_var'           => false,
		'can_export'          => true,
		'delete_with_user'    => false,
	) );
}

function hm_editable_enabled() {
	return '1' === get_option( 'hm_editable', '0' );
}

/** Adresse → numéro de la page importée et publiée. */
function hm_editable_index() {
	$index = get_option( 'hm_editable_index', array() );
	return is_array( $index ) ? $index : array();
}

function hm_rebuild_index() {
	$ids   = get_posts( array(
		'post_type'        => HM_CPT,
		'post_status'      => 'publish',
		'numberposts'      => -1,
		'fields'           => 'ids',
		'orderby'          => 'ID',
		'order'            => 'ASC',
		'no_found_rows'    => true,
		'suppress_filters' => true,
	) );
	$index = array();
	foreach ( $ids as $id ) {
		$path = (string) get_post_meta( $id, '_hm_path', true );
		if ( '' !== $path && ! isset( $index[ $path ] ) ) {
			$index[ $path ] = (int) $id;
		}
	}
	update_option( 'hm_editable_index', $index, true );
	return $index;
}
add_action( 'save_post_' . HM_CPT, 'hm_rebuild_index' );
add_action( 'deleted_post', function ( $id, $post = null ) {
	if ( $post && HM_CPT === $post->post_type ) {
		hm_rebuild_index();
	}
}, 10, 2 );

/** Page modifiable à afficher pour cette adresse (ou null : version du thème). */
function hm_editable_post( $path ) {
	if ( ! hm_editable_enabled() ) {
		return null;
	}
	$index = hm_editable_index();
	if ( empty( $index[ $path ] ) ) {
		return null;
	}
	$post = get_post( (int) $index[ $path ] );
	return ( $post && HM_CPT === $post->post_type && 'publish' === $post->post_status ) ? $post : null;
}

/** Contenu d'une page modifiable, prêt pour <main>. */
function hm_post_html( $post ) {
	$content = (string) $post->post_content;
	return function_exists( 'do_blocks' ) ? do_blocks( $content ) : $content;
}

/** Sections de la version du thème → blocs « HTML personnalisé ». */
function hm_blocks( $main ) {
	$blocks = array();
	foreach ( explode( "\n<!--hm-->\n", (string) $main ) as $section ) {
		$blocks[] = "<!-- wp:html -->\n" . $section . "\n<!-- /wp:html -->";
	}
	return implode( "\n\n", $blocks );
}

/** Données FAQ pour Google (FAQPage), recalculées à partir des questions de la page. */
function hm_faq_ld( $html ) {
	// Même règle que build.py (FAQ_QA) : un <details> sans réponse (avis « Lire la suite ») n'est pas une question.
	if ( ! preg_match_all( '~<details>\s*<summary>((?:(?!</summary>).)*?)</summary>\s*<div class="answer">((?:(?!</details>).)*?)</div>\s*</details>~s', (string) $html, $found, PREG_SET_ORDER ) ) {
		return '';
	}
	$items = array();
	foreach ( $found as $qa ) {
		$question = hm_plain_text( $qa[1], false );
		$answer   = hm_plain_text( $qa[2], true );
		if ( '' !== $question && '' !== $answer ) {
			$items[] = array(
				'@type'          => 'Question',
				'name'           => $question,
				'acceptedAnswer' => array( '@type' => 'Answer', 'text' => $answer ),
			);
		}
	}
	if ( ! $items ) {
		return '';
	}
	$json = wp_json_encode( array( '@context' => 'https://schema.org', '@type' => 'FAQPage', 'mainEntity' => $items ), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
	return $json ? '<script type="application/ld+json">' . str_replace( '</', '<\/', $json ) . '</script>' : '';
}

/** Texte brut d'une question ou d'une réponse (mêmes règles que la version du site). */
function hm_plain_text( $html, $answer ) {
	if ( $answer ) {
		$html = preg_replace( '~</?(?:sup|sub|strong|em|b|i|a|span|small|abbr|mark|u|s|time|code)\b[^>]*>~i', '', $html );
		$html = preg_replace( '~<[^>]+>~', ' ', (string) $html );
	} else {
		$html = preg_replace( '~<[^>]+>~', '', $html );
	}
	$text = html_entity_decode( (string) $html, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	$flat = preg_replace( '~[\s\x{00A0}\x{2000}-\x{200B}\x{202F}\x{205F}\x{3000}]+~u', ' ', $text );
	return trim( null === $flat ? $text : $flat );
}

/** Aperçu depuis l'éditeur (lien signé, réservé aux personnes qui peuvent modifier la page). */
function hm_serve_preview() {
	$id    = isset( $_GET['hm_preview'] ) ? absint( $_GET['hm_preview'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
	$nonce = isset( $_GET['hm_nonce'] ) ? sanitize_key( wp_unslash( $_GET['hm_nonce'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
	if ( ! $id || ! wp_verify_nonce( $nonce, 'hm_preview_' . $id ) || ! current_user_can( 'edit_post', $id ) ) {
		wp_die( 'Aperçu indisponible : rechargez la page de modification, puis cliquez à nouveau sur « Aperçu ».', 'HOMEOMED', array( 'response' => 403 ) );
	}
	$post = get_post( $id );
	$path = $post ? (string) get_post_meta( $id, '_hm_path', true ) : '';
	$map  = hm_map();
	if ( ! $post || HM_CPT !== $post->post_type || ! isset( $map['pages'][ $path ] ) ) {
		wp_die( 'Cette page n’existe pas dans le site.', 'HOMEOMED', array( 'response' => 404 ) );
	}
	$data = hm_page_data( $map['pages'][ $path ]['id'] );
	if ( ! $data ) {
		wp_die( 'Cette page n’existe pas dans le site.', 'HOMEOMED', array( 'response' => 404 ) );
	}
	$autosave = wp_get_post_autosave( $id, get_current_user_id() );
	if ( $autosave && strtotime( $autosave->post_modified_gmt ) >= strtotime( $post->post_modified_gmt ) ) {
		$post = $autosave;
	}
	$main = hm_post_html( $post );
	$faq  = '' !== $data['faq'] ? hm_faq_ld( hm_fill( $main ) ) : '';
	nocache_headers();
	hm_send( $data['shell'], $main, $faq, 200, array( 'X-Robots-Tag' => 'noindex, nofollow' ) );
}

/** Repères ← adresses réelles (à l'enregistrement). */
function hm_to_markers( $html ) {
	$assets = hm_assets_url();
	$html   = strtr( (string) $html, array(
		set_url_scheme( $assets, 'https' )  => '%%HM_ASSETS%%',
		set_url_scheme( $assets, 'http' )   => '%%HM_ASSETS%%',
		wp_make_link_relative( $assets )    => '%%HM_ASSETS%%',
	) );
	$home = hm_home();
	return strtr( $html, array(
		set_url_scheme( $home, 'https' ) . '/' => '%%HM_HOME%%/',
		set_url_scheme( $home, 'http' ) . '/'  => '%%HM_HOME%%/',
	) );
}

// Enregistrement : les adresses du thème redeviennent des repères.
add_filter( 'wp_insert_post_data', function ( $data ) {
	if ( isset( $data['post_type'] ) && HM_CPT === $data['post_type'] ) {
		$data['post_content'] = hm_to_markers( $data['post_content'] );
	}
	return $data;
} );

// Éditeur : les repères sont remplacés par les vraies adresses (images visibles dans l'aperçu des blocs).
add_filter( 'rest_prepare_' . HM_CPT, function ( $response ) {
	$data = $response->get_data();
	if ( isset( $data['content']['raw'] ) ) {
		$data['content']['raw'] = hm_fill( $data['content']['raw'] );
	}
	if ( isset( $data['content']['rendered'] ) ) {
		$data['content']['rendered'] = hm_fill( $data['content']['rendered'] );
	}
	$response->set_data( $data );
	return $response;
} );
add_filter( 'content_edit_pre', function ( $content, $post_id = 0 ) {
	return HM_CPT === get_post_type( $post_id ) ? hm_fill( $content ) : $content;
}, 10, 2 );

// « Voir la page » : la vraie adresse du site.
add_filter( 'post_type_link', function ( $link, $post ) {
	if ( HM_CPT === $post->post_type ) {
		$path = (string) get_post_meta( $post->ID, '_hm_path', true );
		if ( '' !== $path ) {
			return home_url( $path );
		}
	}
	return $link;
}, 10, 2 );

// « Aperçu » : la page complète, avec en-tête et pied de page, telle qu'elle sera en ligne.
add_filter( 'preview_post_link', function ( $link, $post ) {
	if ( HM_CPT !== $post->post_type ) {
		return $link;
	}
	return add_query_arg( array(
		'hm_preview' => $post->ID,
		'hm_nonce'   => wp_create_nonce( 'hm_preview_' . $post->ID ),
	), home_url( '/' ) );
}, 10, 2 );

// Seul le bloc « HTML personnalisé » : chaque section garde sa mise en page.
add_filter( 'allowed_block_types_all', function ( $allowed, $context ) {
	if ( isset( $context->post ) && $context->post instanceof WP_Post && HM_CPT === $context->post->post_type ) {
		return array( 'core/html' );
	}
	return $allowed;
}, 10, 2 );

/** Importe les pages qui ne sont pas encore dans WordPress. Renvoie le nombre de pages créées. */
function hm_import_pages() {
	$map  = hm_map();
	$have = array();
	$ids  = get_posts( array(
		'post_type'        => HM_CPT,
		'post_status'      => array( 'publish', 'draft', 'pending', 'private', 'future' ),
		'numberposts'      => -1,
		'fields'           => 'ids',
		'suppress_filters' => true,
	) );
	foreach ( $ids as $id ) {
		$have[ (string) get_post_meta( $id, '_hm_path', true ) ] = true;
	}
	$kses = false !== has_filter( 'content_save_pre', 'wp_filter_post_kses' );
	if ( $kses ) {
		kses_remove_filters(); // formulaires, icônes et cartes de la page restent intacts
	}
	$created = 0;
	foreach ( $map['pages'] as $path => $info ) {
		if ( empty( $info['editable'] ) || isset( $have[ $path ] ) ) {
			continue;
		}
		$data = hm_page_data( $info['id'] );
		if ( ! $data ) {
			continue;
		}
		$id = wp_insert_post( wp_slash( array(
			'post_type'      => HM_CPT,
			'post_status'    => 'publish',
			'post_title'     => $info['label'],
			'post_name'      => $info['id'],
			'post_content'   => hm_blocks( $data['main'] ),
			'menu_order'     => (int) $info['order'],
			'comment_status' => 'closed',
			'ping_status'    => 'closed',
			'meta_input'     => array( '_hm_path' => $path, '_hm_version' => $map['version'] ),
		) ), true );
		if ( ! is_wp_error( $id ) ) {
			$created++;
		}
	}
	if ( $kses ) {
		kses_init_filters();
	}
	hm_rebuild_index();
	return $created;
}

/** Remet une page modifiable à la version du thème (l'ancienne reste dans les révisions). */
function hm_reset_page( $id ) {
	$post = get_post( $id );
	$path = $post ? (string) get_post_meta( $id, '_hm_path', true ) : '';
	$map  = hm_map();
	if ( ! $post || HM_CPT !== $post->post_type || ! isset( $map['pages'][ $path ] ) ) {
		return false;
	}
	$data = hm_page_data( $map['pages'][ $path ]['id'] );
	if ( ! $data ) {
		return false;
	}
	$kses = false !== has_filter( 'content_save_pre', 'wp_filter_post_kses' );
	if ( $kses ) {
		kses_remove_filters();
	}
	$result = wp_update_post( wp_slash( array( 'ID' => $id, 'post_content' => hm_blocks( $data['main'] ) ) ), true );
	if ( $kses ) {
		kses_init_filters();
	}
	if ( is_wp_error( $result ) ) {
		return false;
	}
	update_post_meta( $id, '_hm_version', $map['version'] );
	return true;
}
