const {updateAffiliations} = require('./update_characters_by_affiliation');

module.exports = {
    exec: app => updateAffiliations(app, 'evewho:affiliates:recent'),
    span: 10
}
