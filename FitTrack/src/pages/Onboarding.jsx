import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FilePlus, Fire } from '@phosphor-icons/react'
import { saveUserProfile } from '../services/profileService'
import { getLocalDateKey } from '../utils/dateUtils'
import { FITNESS_GOALS } from '../utils/fitnessGoals'
import '../index.css'

function Onboarding() {
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    date_of_birth: '',
    gender: '',
    height: '',
    current_weight: '',
    target_weight: '',
    fitness_goal: '',
    activity_level: '',
    dietary_preference: ''
  })
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState({})

  const validateField = (field, value) => {
    const newErrors = { ...errors }

    switch (field) {
      case 'height':
        const height = parseFloat(value)
        if (value && (height < 100 || height > 250)) {
          newErrors.height = 'La taille doit être entre 100 et 250 cm'
        } else {
          delete newErrors.height
        }
        break

      case 'current_weight':
        const currentWeight = parseFloat(value)
        if (value && (currentWeight < 20 || currentWeight > 300)) {
          newErrors.current_weight = 'Le poids doit être entre 30 et 300 kg'
        } else {
          delete newErrors.current_weight
        }
        break

      case 'target_weight':
        const targetWeight = parseFloat(value)
        if (value && (targetWeight < 30 || targetWeight > 300)) {
          newErrors.target_weight = 'Le poids cible doit être entre 30 et 300 kg'
        } else {
          delete newErrors.target_weight
        }
        break

      case 'date_of_birth':
        if (value) {
          const birthDate = new Date(`${value}T00:00:00`) // minuit local, pas UTC
          const today = new Date()
          const age = today.getFullYear() - birthDate.getFullYear()
          const monthDiff = today.getMonth() - birthDate.getMonth()
          const actualAge = monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate()) ? age - 1 : age

          if (actualAge < 13 || actualAge > 120) {
            newErrors.date_of_birth = 'Vous devez avoir entre 13 et 120 ans'
          } else {
            delete newErrors.date_of_birth
          }
        }
        break

      case 'first_name':
      case 'last_name':
        if (value && value.length < 2) {
          newErrors[field] = 'Minimum 2 caractères'
        } else if (value && value.length > 50) {
          newErrors[field] = 'Maximum 50 caractères'
        } else {
          delete newErrors[field]
        }
        break

      default:
        break
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const updateField = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    validateField(field, value)
  }

  const canProceedToNextStep = () => {
    if (step === 1) {
      return formData.first_name.trim() && 
             formData.last_name.trim() && 
             formData.date_of_birth && 
             formData.gender &&
             !errors.first_name &&
             !errors.last_name &&
             !errors.date_of_birth
    }
    if (step === 2) {
      return formData.height && 
             formData.current_weight && 
             formData.target_weight &&
             !errors.height &&
             !errors.current_weight &&
             !errors.target_weight
    }
    if (step === 3) {
      return formData.fitness_goal && formData.activity_level
    }
    return true
  }

  const nextStep = () => {
    if (step < 4 && canProceedToNextStep()) {
      setStep(step + 1)
    }
  }

  const prevStep = () => {
    if (step > 1) setStep(step - 1)
  }

  const handleSubmit = async () => {
    if (!canProceedToNextStep()) return
    
    setLoading(true)
    try {
      await saveUserProfile(formData)
      navigate('/')
    } catch (error) {
      alert('Erreur lors de la sauvegarde du profil')
    } finally {
      setLoading(false)
    }
  }

  // Valeurs et libellés partagés avec la fiche profil ; seule la présentation est locale
  const goalCards = {
    lose_weight: { icon: <Fire size={38} />, desc: 'Brûler les graisses' },
    gain_muscle: { icon: '💪', desc: 'Gagner du muscle' },
    maintain: { icon: '⚖️', desc: 'Stabiliser' },
    recomp: { icon: '⚡', desc: 'Transformer' }
  }
  const fitnessGoals = FITNESS_GOALS.map((goal) => ({ ...goal, ...goalCards[goal.value] }))

  const activityLevels = [
    { value: 'sedentary', label: 'Sédentaire', icon: '🪑', desc: 'Peu ou pas d\'exercice' },
    { value: 'light', label: 'Léger', icon: '🚶', desc: '1-3 jours/semaine' },
    { value: 'moderate', label: 'Modéré', icon: '🏃', desc: '3-5 jours/semaine' },
    { value: 'active', label: 'Actif', icon: '🏋️', desc: '6-7 jours/semaine' },
    { value: 'very_active', label: 'Très actif', icon: <Fire size={26} />, desc: 'Entraînement intensif' }
  ]

  const renderStep1 = () => (
    <div className="step-content">
      <h2 className="step-title">
        <span className="step-icon">📜</span>
        Faisons connaissance
      </h2>
      <p className="step-description">Parlez-nous un peu de vous</p>

      <div className="form-group">
        <label className="form-label">Prénom <span className="required">*</span></label>
        <input
          type="text"
          className="form-input"
          value={formData.first_name}
          onChange={(e) => updateField('first_name', e.target.value)}
          placeholder="Jean"
        />
        {errors.first_name && <span className="error-message">{errors.first_name}</span>}
      </div>

      <div className="form-group">
        <label className="form-label">Nom <span className="required">*</span></label>
        <input
          type="text"
          className="form-input"
          value={formData.last_name}
          onChange={(e) => updateField('last_name', e.target.value)}
          placeholder="Dupont"
        />
        {errors.last_name && <span className="error-message">{errors.last_name}</span>}
      </div>

      <div className="form-group">
        <label className="form-label">Date de naissance <span className="required">*</span></label>
        <input
          type="date"
          className="form-input"
          value={formData.date_of_birth}
          onChange={(e) => updateField('date_of_birth', e.target.value)}
          max={getLocalDateKey()}
        />
        {errors.date_of_birth && <span className="error-message">{errors.date_of_birth}</span>}
      </div>

      <div className="form-group">
        <label className="form-label">Genre <span className="required">*</span></label>
        <div className="gender-group">
          <div className="gender-option">
            <input
              type="radio"
              id="male"
              name="gender"
              value="male"
              checked={formData.gender === 'male'}
              onChange={(e) => updateField('gender', e.target.value)}
            />
            <label htmlFor="male" className="gender-label">
              Homme
            </label>
          </div>
          <div className="gender-option">
            <input
              type="radio"
              id="female"
              name="gender"
              value="female"
              checked={formData.gender === 'female'}
              onChange={(e) => updateField('gender', e.target.value)}
            />
            <label htmlFor="female" className="gender-label">
              Femme
            </label>
          </div>
          <div className="gender-option">
            <input
              type="radio"
              id="other"
              name="gender"
              value="other"
              checked={formData.gender === 'other'}
              onChange={(e) => updateField('gender', e.target.value)}
            />
          </div>
        </div>
      </div>
    </div>
  )

  const renderStep2 = () => (
    <div className="step-content">
      <h2 className="step-title">
        <span className="step-icon">📏</span>
        Vos mensurations
      </h2>
      <p className="step-description">Ces informations nous aident à personnaliser vos objectifs</p>

      <div className="form-group">
        <label className="form-label">Taille (cm) <span className="required">*</span></label>
        <input
          type="number"
          className="form-input"
          value={formData.height}
          onChange={(e) => updateField('height', e.target.value)}
          placeholder="175"
          min="50"
          max="250"
        />
        {errors.height && <span className="error-message">{errors.height}</span>}
      </div>

      <div className="form-group">
        <label className="form-label">Poids actuel (kg) <span className="required">*</span></label>
        <input
          type="number"
          step="0.1"
          className="form-input"
          value={formData.current_weight}
          onChange={(e) => updateField('current_weight', e.target.value)}
          placeholder="70.0"
          min="20"
          max="300"
        />
        {errors.current_weight && <span className="error-message">{errors.current_weight}</span>}
      </div>

      <div className="form-group">
        <label className="form-label">Poids cible (kg) <span className="required">*</span></label>
        <input
          type="number"
          step="0.1"
          className="form-input"
          value={formData.target_weight}
          onChange={(e) => updateField('target_weight', e.target.value)}
          placeholder="65.0"
          min="20"
          max="300"
        />
        {errors.target_weight && <span className="error-message">{errors.target_weight}</span>}
      </div>
    </div>
  )

  const renderStep3 = () => (
    <div className="step-content">
      <h2 className="step-title">
        <span className="step-icon">🎯</span>
        Votre objectif
      </h2>
      <p className="step-description">Quel est votre objectif principal ?</p>

      <div className="goals-grid">
        {fitnessGoals.map(goal => (
          <div
            key={goal.value}
            className={`goal-card ${formData.fitness_goal === goal.value ? 'selected' : ''}`}
            onClick={() => updateField('fitness_goal', goal.value)}
          >
            <div className="goal-content">
              <span className="goal-icon">{goal.icon}</span>
              <div className="goal-label">{goal.label}</div>
              <div className="goal-desc">{goal.desc}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="form-group">
        <label className="form-label">Niveau d'activité physique <span className="required">*</span></label>
        <div className="activity-list">
          {activityLevels.map(activity => (
            <div
              key={activity.value}
              className={`activity-item ${formData.activity_level === activity.value ? 'selected' : ''}`}
              onClick={() => updateField('activity_level', activity.value)}
            >
              <span className="activity-icon">{activity.icon}</span>
              <div className="activity-info">
                <div className="activity-name">{activity.label}</div>
                <div className="activity-desc">{activity.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  const renderStep4 = () => (
    <div className="step-content">
      <h2 className="step-title">
        <span className="step-icon">✅</span>
        Récapitulatif
      </h2>
      <p className="step-description">Vérifiez vos informations avant de commencer</p>

      <div className="summary-grid">
        <div className="summary-card">
          <div className="summary-label">Nom complet</div>
          <div className="summary-value">{formData.first_name} {formData.last_name}</div>
        </div>

        <div className="summary-card">
          <div className="summary-label">Mensurations</div>
          <div className="summary-value">{formData.height} cm • {formData.current_weight} kg → {formData.target_weight} kg</div>
        </div>

        <div className="summary-card">
          <div className="summary-label">Objectif</div>
          <div className="summary-value">
            {fitnessGoals.find(g => g.value === formData.fitness_goal)?.label}
          </div>
        </div>

        <div className="summary-card">
          <div className="summary-label">Activité physique</div>
          <div className="summary-value">
            {activityLevels.find(a => a.value === formData.activity_level)?.label}
          </div>
        </div>
      </div>
    </div>
  )

  const progress = (step / 4) * 100

  return (
    <div className="onboarding-container">
      <div className="background-shapes">
        <div className="shape shape-1"></div>
        <div className="shape shape-2"></div>
        <div className="shape shape-3"></div>
      </div>

      <div className="onboarding-card">
        <div className="onboarding-header">
          <div className="app-logo">
            <FilePlus size={28} />
          </div>
          <h1 className="app-title">FitnessTracker</h1>
          <p className="onboarding-subtitle">Configuration de votre profil</p>
        </div>

        <div className="progress-container">
          <div className="progress-text">
            <span>Étape {step} sur 4</span>
            <span>{Math.round(progress)}% completé</span>
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${progress}%` }}></div>
          </div>
        </div>

        <div className="onboarding-content">
          {step === 1 && renderStep1()}
          {step === 2 && renderStep2()}
          {step === 3 && renderStep3()}
          {step === 4 && renderStep4()}
        </div>

        <div className="onboarding-navigation">
          {step > 1 && (
            <button className="btn btn-secondary" onClick={prevStep}>
              ← Retour
            </button>
          )}
          {step < 4 ? (
            <button 
              className="btn btn-primary" 
              onClick={nextStep}
              disabled={!canProceedToNextStep()}
            >
              Continuer →
            </button>
          ) : (
            <button className="btn btn-primary" onClick={handleSubmit} disabled={loading}>
              {loading ? (
                <>
                  <div className="loading-spinner"></div>
                  Enregistrement...
                </>
              ) : (
                <>
                  ✨ Commencer
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default Onboarding
