<?php
/**
 * Administration : écran « Pages HOMEOMED › Réglages », liste des pages modifiables, messages.
 */
defined( 'ABSPATH' ) || exit;

add_action( 'admin_menu', function () {
	add_submenu_page( 'edit.php?post_type=' . HM_CPT, 'Réglages du site HOMEOMED', 'Réglages', 'manage_options', 'hm-reglages', 'hm_settings_screen' );
} );

function hm_settings_url( $args = array() ) {
	return add_query_arg( array_merge( array( 'post_type' => HM_CPT, 'page' => 'hm-reglages' ), $args ), admin_url( 'edit.php' ) );
}

function hm_settings_screen() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$map      = hm_map();
	$editable = array_filter( $map['pages'], function ( $p ) {
		return ! empty( $p['editable'] );
	} );
	$imported = count( array_intersect_key( hm_editable_index(), $editable ) );
	$on       = hm_editable_enabled();
	$msg      = isset( $_GET['hm_msg'] ) ? sanitize_key( wp_unslash( $_GET['hm_msg'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
	$count    = isset( $_GET['hm_n'] ) ? absint( $_GET['hm_n'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
	$api      = (string) get_option( 'hm_api_base', '' );
	?>
	<div class="wrap">
		<h1>Site HOMEOMED</h1>
		<?php if ( 'import' === $msg ) : ?>
			<div class="notice notice-success is-dismissible"><p><?php echo esc_html( 0 === $count ? 'Toutes les pages étaient déjà importées.' : sprintf( '%d pages importées. Elles sont maintenant affichées sur le site (contenu identique pour l’instant).', $count ) ); ?></p></div>
		<?php elseif ( 'saved' === $msg ) : ?>
			<div class="notice notice-success is-dismissible"><p>Réglages enregistrés.</p></div>
		<?php endif; ?>

		<div class="card" style="max-width:820px">
			<h2>Version du site</h2>
			<p>Version <strong><?php echo esc_html( $map['version'] ); ?></strong>, générée le <?php echo esc_html( $map['built'] ); ?>
				: <?php echo esc_html( count( $map['pages'] ) - 1 ); ?> pages (français et anglais) et <?php echo esc_html( count( $map['redirects'] ) ); ?> anciennes adresses redirigées.</p>
			<p>Pages affichées sur le site :
				<strong><?php echo $on && $imported ? esc_html( sprintf( 'pages modifiables (%d sur %d), version du thème pour les autres', $imported, count( $editable ) ) ) : 'version du thème (clé en main)'; ?></strong>.</p>
			<p><a class="button" href="<?php echo esc_url( home_url( '/' ) ); ?>" target="_blank" rel="noopener">Voir le site</a></p>
		</div>

		<div class="card" style="max-width:820px">
			<h2>Pages modifiables</h2>
			<p>L’import crée une page WordPress par page du site, dans le menu <strong>Pages HOMEOMED</strong>. Chaque section de la page devient un bloc « HTML personnalisé » : vous modifiez le texte directement dans le code de la section, puis vous cliquez sur « Mettre à jour ». Le bouton « Aperçu » montre la page complète avant publication.</p>
			<p>L’en-tête, le menu, le pied de page et les balises SEO (titre, description) restent ceux du thème. Une page mise à la corbeille ou en brouillon reprend la version du thème.</p>
			<p>Après une mise à jour du thème, les pages déjà importées gardent leur contenu modifié. Pour reprendre la nouvelle version d’une page : <em>Pages HOMEOMED</em>, survolez la page, puis « Revenir à la version du thème » (l’ancienne version reste dans les révisions).</p>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<?php wp_nonce_field( 'hm_import' ); ?>
				<input type="hidden" name="action" value="hm_import">
				<p><button type="submit" class="button button-primary"><?php echo $imported ? 'Importer les pages manquantes' : 'Importer les pages dans WordPress'; ?></button>
					<span class="description" style="margin-left:8px"><?php echo esc_html( sprintf( '%d pages importées sur %d.', $imported, count( $editable ) ) ); ?></span></p>
			</form>
		</div>

		<div class="card" style="max-width:820px">
			<h2>Réglages</h2>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<?php wp_nonce_field( 'hm_settings' ); ?>
				<input type="hidden" name="action" value="hm_settings">
				<p><label><input type="checkbox" name="hm_editable" value="1" <?php checked( $on ); ?>> Afficher les pages modifiées dans WordPress</label><br>
					<span class="description">Décoché : le site affiche la version d’origine du thème (utile en cas de souci après une modification).</span></p>
				<p><label for="hm_api_base"><strong>Serveur des créneaux d’appel et de « Mon rendez-vous »</strong></label><br>
					<input type="url" class="regular-text code" id="hm_api_base" name="hm_api_base" value="<?php echo esc_attr( $api ); ?>" placeholder="<?php echo esc_attr( $map['api'] ); ?>"><br>
					<span class="description">Laisser vide pour le serveur habituel (<?php echo esc_html( $map['api'] ); ?>), qui lit le calendrier de Paola. L’espace admin du cabinet reste à cette adresse, suivie de /admin/.</span></p>
				<?php submit_button( 'Enregistrer' ); ?>
			</form>
		</div>
	</div>
	<?php
}

add_action( 'admin_post_hm_import', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( 'Action non autorisée.', 'HOMEOMED', array( 'response' => 403 ) );
	}
	check_admin_referer( 'hm_import' );
	$created = hm_import_pages();
	update_option( 'hm_editable', '1' );
	wp_safe_redirect( hm_settings_url( array( 'hm_msg' => 'import', 'hm_n' => $created ) ) );
	exit;
} );

add_action( 'admin_post_hm_settings', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( 'Action non autorisée.', 'HOMEOMED', array( 'response' => 403 ) );
	}
	check_admin_referer( 'hm_settings' );
	update_option( 'hm_editable', empty( $_POST['hm_editable'] ) ? '0' : '1' );
	$api = isset( $_POST['hm_api_base'] ) ? trim( (string) wp_unslash( $_POST['hm_api_base'] ) ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
	update_option( 'hm_api_base', '' === $api ? '' : untrailingslashit( esc_url_raw( $api, array( 'https', 'http' ) ) ) );
	wp_safe_redirect( hm_settings_url( array( 'hm_msg' => 'saved' ) ) );
	exit;
} );

add_action( 'admin_post_hm_reset', function () {
	$id = isset( $_GET['post'] ) ? absint( $_GET['post'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- vérifié ci-dessous
	if ( ! $id || ! current_user_can( 'edit_post', $id ) ) {
		wp_die( 'Action non autorisée.', 'HOMEOMED', array( 'response' => 403 ) );
	}
	check_admin_referer( 'hm_reset_' . $id );
	$ok = hm_reset_page( $id );
	wp_safe_redirect( add_query_arg( array( 'post_type' => HM_CPT, 'hm_msg' => $ok ? 'reset' : 'reset_fail' ), admin_url( 'edit.php' ) ) );
	exit;
} );

// Liste des pages : adresse sur le site, dernière modification, ordre du site.
add_filter( 'manage_' . HM_CPT . '_posts_columns', function ( $cols ) {
	$out = array();
	foreach ( $cols as $key => $label ) {
		if ( 'date' === $key ) {
			continue;
		}
		$out[ $key ] = $label;
		if ( 'title' === $key ) {
			$out['hm_path'] = 'Adresse sur le site';
		}
	}
	$out['hm_modified'] = 'Dernière modification';
	return $out;
} );

add_action( 'manage_' . HM_CPT . '_posts_custom_column', function ( $col, $id ) {
	if ( 'hm_path' === $col ) {
		$path = (string) get_post_meta( $id, '_hm_path', true );
		printf( '<a href="%s" target="_blank" rel="noopener"><code>%s</code></a>', esc_url( home_url( $path ) ), esc_html( $path ) );
	} elseif ( 'hm_modified' === $col ) {
		echo esc_html( get_post_modified_time( 'd.m.Y H:i', false, $id ) );
	}
}, 10, 2 );

add_action( 'pre_get_posts', function ( $query ) {
	if ( is_admin() && $query->is_main_query() && HM_CPT === $query->get( 'post_type' ) && ! $query->get( 'orderby' ) ) {
		$query->set( 'orderby', 'menu_order' );
		$query->set( 'order', 'ASC' );
	}
} );

add_filter( 'post_row_actions', function ( $actions, $post ) {
	if ( HM_CPT !== $post->post_type ) {
		return $actions;
	}
	unset( $actions['inline hide-if-no-js'] );
	if ( current_user_can( 'edit_post', $post->ID ) ) {
		$url                 = wp_nonce_url( admin_url( 'admin-post.php?action=hm_reset&post=' . $post->ID ), 'hm_reset_' . $post->ID );
		$confirm             = wp_json_encode( 'Remplacer le contenu de cette page par la version du thème ? La version actuelle reste disponible dans les révisions.' );
		$actions['hm_reset'] = sprintf( '<a href="%s" onclick="return confirm(%s)">Revenir à la version du thème</a>', esc_url( $url ), esc_attr( $confirm ) );
	}
	return $actions;
}, 10, 2 );

// Messages : thème activé (voir functions.php), permaliens, actions sur la liste.

add_action( 'admin_notices', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	if ( '' === (string) get_option( 'permalink_structure' ) ) {
		printf( '<div class="notice notice-error"><p><strong>HOMEOMED :</strong> les pages du site ne peuvent pas s’afficher avec les permaliens « Simple ». Choisissez par exemple « Titre de la publication » dans <a href="%s">Réglages › Permaliens</a>, puis enregistrez.</p></div>', esc_url( admin_url( 'options-permalink.php' ) ) );
	}
	if ( '1' === get_option( 'hm_welcome' ) ) {
		delete_option( 'hm_welcome' );
		printf( '<div class="notice notice-success is-dismissible"><p><strong>Le site HOMEOMED est en ligne.</strong> <a href="%s" target="_blank" rel="noopener">Voir le site</a> · Pages modifiables et réglages : <a href="%s">Pages HOMEOMED › Réglages</a>.</p></div>', esc_url( home_url( '/' ) ), esc_url( hm_settings_url() ) );
	}
	$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
	if ( $screen && 'edit-' . HM_CPT === $screen->id && isset( $_GET['hm_msg'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$ok = 'reset' === sanitize_key( wp_unslash( $_GET['hm_msg'] ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		printf( '<div class="notice notice-%s is-dismissible"><p>%s</p></div>', $ok ? 'success' : 'error', esc_html( $ok ? 'La page a repris la version du thème.' : 'La page n’a pas pu être remise à la version du thème.' ) );
	}
} );
