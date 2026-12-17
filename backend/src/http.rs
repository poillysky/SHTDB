use axum::Router;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;

use crate::auth;
use crate::export;
use crate::settings;
use crate::state::AppState;
use crate::stubs;

pub fn router(state: AppState) -> Router {
    Router::new()
        .merge(auth::routes::router())
        .merge(export::router())
        .merge(settings::router())
        .merge(stubs::router())
        .with_state(state)
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
}
